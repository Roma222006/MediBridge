import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { formatDate, formatTime } from '../utils/formatters';
import { socket } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { generatePrescriptionPDF } from '../utils/prescriptionPdf';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Monitor,
  PhoneOff,
  ShieldCheck,
  AlertTriangle,
  Clock,
  ArrowLeft,
  FileText,
  Save,
  Send,
  Building2,
  CheckCircle,
  RefreshCw,
  Lock,
  Plus,
  Trash2,
  HeartPulse,
  User,
  Stethoscope,
  Download,
  MessageSquare,
  SendHorizontal
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/ui/Button';
import { useTranslation } from 'react-i18next';

export default function TeleconsultRoomPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [sessionData, setSessionData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [joinError, setJoinError] = useState(null);
  const [actionMsg, setActionMsg] = useState(null);
  const [timerSeconds, setTimerSeconds] = useState(0);

  // WebRTC Audio/Video States
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [streamActive, setStreamActive] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [peerName, setPeerName] = useState('');
  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const pendingIceCandidatesRef = useRef([]);

  const isDoctor = user?.role === 'doctor';
  const [doctorIdentity, setDoctorIdentity] = useState(null);

  // Clinical Consultation Desk States (always start empty; loaded from server if recorded)
  const [activeTab, setActiveTab] = useState(isDoctor ? 'notes' : 'prescription'); // 'notes' / 'doctor_info', 'prescription', 'vault', 'chat'
  const [notesContent, setNotesContent] = useState('');
  const [saveStatus, setSaveStatus] = useState('Unsaved');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteVersion, setNoteVersion] = useState(1);
  const [recommendInPerson, setRecommendInPerson] = useState(false);
  const [prescriptions, setPrescriptions] = useState([]);
  const [newDrug, setNewDrug] = useState('');
  const [newDose, setNewDose] = useState('');
  const [newFreq, setNewFreq] = useState('');
  const [newDuration, setNewDuration] = useState('');

  // Consent-gated Vault records
  const [vaultRecords, setVaultRecords] = useState([]);
  const [vaultError, setVaultError] = useState('');
  const [vaultLoading, setVaultLoading] = useState(false);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');

  const handleSendChat = (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const newMsg = {
      sender: isDoctor ? 'doctor' : 'patient',
      name: user?.fullName || (isDoctor ? 'Dr. Attending' : 'Patient'),
      time: formatTime(new Date()),
      text: chatInput.trim()
    };

    setChatMessages((prev) => [...prev, newMsg]);
    socket.emit('teleconsult_chat', { roomId: id, message: newMsg });
    setChatInput('');
  };

  const localDraftKey = `teleconsult_draft_${id}`;

  useEffect(() => {
    initSession();
    initWebRTCStream();

    // Announce entry into the teleconsultation room
    const myName = user?.fullName || (isDoctor ? 'Dr. Attending' : 'Patient');
    socket.emit('join_teleconsult_room', {
      roomId: id,
      participantName: myName,
      role: user?.role,
      userId: user?._id || user?.id
    });

    // Listen for other participant joining
    socket.on('participant_joined', async (data) => {
      setPeerName(data.participantName || (isDoctor ? 'Patient' : 'Attending Physician'));
      setActionMsg({
        type: 'info',
        text: `${data.participantName || 'The other participant'} has joined the secure video consultation.`
      });

      // The attending physician automatically initiates the WebRTC offer
      if (isDoctor && peerConnectionRef.current) {
        try {
          const offer = await peerConnectionRef.current.createOffer();
          await peerConnectionRef.current.setLocalDescription(offer);
          socket.emit('webrtc_offer', { roomId: id, offer });
        } catch (err) {
          console.error('[WebRTC] Error initiating offer:', err);
        }
      }
    });

    // Handle incoming WebRTC Offer
    socket.on('webrtc_offer', async ({ offer }) => {
      if (peerConnectionRef.current && offer) {
        try {
          await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(offer));
          while (pendingIceCandidatesRef.current.length > 0) {
            const c = pendingIceCandidatesRef.current.shift();
            await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          const answer = await peerConnectionRef.current.createAnswer();
          await peerConnectionRef.current.setLocalDescription(answer);
          socket.emit('webrtc_answer', { roomId: id, answer });
        } catch (err) {
          console.error('[WebRTC] Error handling offer:', err);
        }
      }
    });

    // Handle incoming WebRTC Answer
    socket.on('webrtc_answer', async ({ answer }) => {
      if (peerConnectionRef.current && answer) {
        try {
          await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(answer));
          while (pendingIceCandidatesRef.current.length > 0) {
            const c = pendingIceCandidatesRef.current.shift();
            await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        } catch (err) {
          console.error('[WebRTC] Error setting remote answer:', err);
        }
      }
    });

    // Handle incoming ICE candidate
    socket.on('webrtc_ice_candidate', async ({ candidate }) => {
      if (candidate) {
        if (peerConnectionRef.current && peerConnectionRef.current.remoteDescription) {
          try {
            await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (err) {
            console.warn('[WebRTC] ICE candidate could not be applied:', err);
          }
        } else {
          pendingIceCandidatesRef.current.push(candidate);
        }
      }
    });

    // Handle incoming real-time chat messages from peer
    socket.on('teleconsult_chat', (incomingMsg) => {
      setChatMessages((prev) => [...prev, incomingMsg]);
    });

    // Handle participant disconnection
    socket.on('participant_left', (data) => {
      setRemoteConnected(false);
      setActionMsg({
        type: 'info',
        text: `${data.participantName || 'Participant'} has disconnected from this teleconsult session.`
      });
    });

    socket.on('session_concluded', () => {
      setActionMsg({
        type: 'info',
        text: t('doctor.teleconsult.theAttendingPhysicianHasConcluded')
      });
    });

    return () => {
      socket.emit('leave_teleconsult_room', { roomId: id });
      socket.off('participant_joined');
      socket.off('webrtc_offer');
      socket.off('webrtc_answer');
      socket.off('webrtc_ice_candidate');
      socket.off('teleconsult_chat');
      socket.off('participant_left');
      socket.off('session_concluded');
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
        peerConnectionRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, [id, user]);

  useEffect(() => {
    const interval = setInterval(() => {
      setTimerSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const initSession = async () => {
    setJoinError(null);
    if (isDoctor) {
      api
        .get('/doctor/profile')
        .then((profileRes) => {
          if (profileRes.data?.success && profileRes.data?.data) {
            setDoctorIdentity(profileRes.data.data);
          }
        })
        .catch(() => null);
    }

    // Check if id is a valid 24-character hexadecimal Mongo ObjectId
    const isMongoId = /^[0-9a-fA-F]{24}$/.test(id);

    if (!isMongoId) {
      setJoinError(t('doctor.teleconsult.invalidSessionReference'));
      setLoading(false);
      return;
    }

    try {
      const res = await api.post(`/teleconsult/session/${id}/join`);
      if (res.data?.success) {
        const joined = res.data.data;
        setSessionData(joined);
        if (joined?.doctorProfile) {
          setDoctorIdentity(joined.doctorProfile);
        }

        if (user?.role === 'doctor') {
          try {
            const notesRes = await api.get(`/teleconsult/session/${id}/notes`);
            const savedNote = notesRes.data?.data?.note || notesRes.data?.data;
            if (savedNote && (savedNote.content || savedNote.chiefComplaint || savedNote.diagnosis)) {
              setNotesContent(savedNote.content || savedNote.chiefComplaint || '');
              setRecommendInPerson(Boolean(savedNote.recommendInPerson));
              setNoteVersion(savedNote.version || 1);
              setSaveStatus('Saved');
            }
          } catch {
            // Keep notes empty if none saved on server
          }

          try {
            const rxListRes = await api.get('/doctor/prescriptions');
            const matchingRx = (rxListRes.data?.data || []).find(
              (rx) => String(rx.appointmentId || '') === String(id)
            );
            if (matchingRx && Array.isArray(matchingRx.medications)) {
              setPrescriptions(
                matchingRx.medications.map((m, i) => ({
                  id: `${matchingRx._id}-${i}`,
                  drug: m.name,
                  dose: m.dose || '',
                  freq: m.freq || '',
                  duration: m.duration || ''
                }))
              );
            }
          } catch {
            // Keep prescriptions empty if none saved for session
          }
        }

        setLoading(false);
        return;
      }
    } catch (err) {
      setJoinError(
        err.response?.data?.error?.message || t('doctor.teleconsult.unableToJoinSession')
      );
      setLoading(false);
      return;
    }

    setLoading(false);
  };

  const fetchVaultForRoom = async () => {
    const pid = sessionData?.patientProfileId;
    if (!pid && isDoctor) {
      setVaultRecords([]);
      setVaultError(t('doctor.portal.consentRequiredForVault'));
      return;
    }
    setVaultLoading(true);
    setVaultError('');
    try {
      const url = isDoctor ? `/vault/records?patientProfileId=${pid}` : '/vault/records';
      const res = await api.get(url);
      const payloadData = res.data?.data;
      setVaultRecords(Array.isArray(payloadData) ? payloadData : (payloadData?.records || []));
    } catch (err) {
      setVaultRecords([]);
      setVaultError(
        err.response?.data?.error?.message || t('doctor.portal.consentRequiredForVault')
      );
    } finally {
      setVaultLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'vault' && sessionData) {
      fetchVaultForRoom();
    }
  }, [activeTab, sessionData]);

  const initWebRTCStream = async () => {
    try {
      // 1. Initialize PeerConnection with standard public STUN servers
      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      });
      peerConnectionRef.current = pc;

      // Forward ICE candidates to signaling server
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc_ice_candidate', {
            roomId: id,
            candidate: event.candidate
          });
        }
      };

      // Receive remote stream
      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          remoteStreamRef.current = event.streams[0];
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = event.streams[0];
          }
          setRemoteConnected(true);
        }
      };

      // 2. Capture local camera and mic
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        setStreamActive(true);
      }
    } catch (err) {
      console.warn('[WebRTC] Camera access denied or inactive; simulation mode active:', err.message);
      setStreamActive(false);
    }
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = !videoEnabled;
      });
    }
    setVideoEnabled(!videoEnabled);
  };

  const toggleAudio = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !audioEnabled;
      });
    }
    setAudioEnabled(!audioEnabled);
  };

  const toggleScreenShare = async () => {
    if (!isScreenSharing) {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = screenStream;
        }
        setIsScreenSharing(true);
        screenStream.getVideoTracks()[0].onended = () => {
          setIsScreenSharing(false);
          if (localVideoRef.current && localStreamRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
          }
        };
      } catch (err) {
        console.warn('[WebRTC] Screen share cancelled');
      }
    } else {
      setIsScreenSharing(false);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }
  };

  const handleAddMedication = (e) => {
    e.preventDefault();
    if (!newDrug.trim()) return;

    const newMed = {
      id: Date.now(),
      drug: newDrug.trim(),
      dose: newDose.trim(),
      freq: newFreq.trim(),
      duration: newDuration.trim()
    };

    setPrescriptions([...prescriptions, newMed]);
    setNewDrug('');
    setNewDose('');
    setNewFreq('');
    setNewDuration('');
    setActionMsg({ type: 'success', text: `Added "${newMed.drug}" to e-Prescription schedule.` });
  };

  const handleRemoveMedication = (medId) => {
    setPrescriptions(prescriptions.filter((m) => m.id !== medId));
  };

  const handleSaveNotes = async () => {
    if (!notesContent.trim()) {
      setActionMsg({ type: 'error', text: t('doctor.teleconsult.enterNotesBeforeSaving') });
      return false;
    }
    setNoteSaving(true);
    try {
      const res = await api.post(`/teleconsult/session/${id}/notes`, {
        content: notesContent.trim(),
        version: noteVersion,
        recommendInPerson,
        isDraft: false
      });
      setSaveStatus('Saved');
      setNoteVersion(res.data?.data?.version || noteVersion + 1);
      setActionMsg({ type: 'success', text: t('doctor.teleconsult.clinicalConsultationNotesCommittedAnd') });
      return true;
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err.response?.data?.error?.message || t('doctor.portal.failedToSaveClinicalNotes')
      });
      return false;
    } finally {
      setNoteSaving(false);
    }
  };

  const handleSaveAndShareRx = async () => {
    if (prescriptions.length === 0) {
      setActionMsg({ type: 'error', text: t('doctor.teleconsult.addMedicationBeforeSavingRx') });
      return;
    }
    try {
      await api.post('/doctor/prescriptions', {
        patientProfileId: sessionData?.patientProfileId || null,
        appointmentId: /^[0-9a-fA-F]{24}$/.test(id) ? id : null,
        patientName: sessionData?.patientName || sessionData?.peerName || 'Patient',
        patientAge: sessionData?.patientAgeDisplay || '',
        date: new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0],
        diagnosis: notesContent.split('\n')[0]?.trim().slice(0, 140) || 'Teleconsultation Rx',
        medications: prescriptions.map((p) => ({
          name: p.drug,
          dose: p.dose || '',
          freq: p.freq || '',
          duration: p.duration || ''
        }))
      });
      setActionMsg({ type: 'success', text: t('doctor.teleconsult.demoPrescriptionSavedNotice') });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err.response?.data?.error?.message || t('doctor.portal.failedToSavePrescription')
      });
    }
  };

  const handleEndSession = async () => {
    if (isDoctor && /^[0-9a-fA-F]{24}$/.test(id)) {
      try {
        await api.post(`/teleconsult/session/${id}/end`, {
          recommendInPerson
        });
      } catch (err) {
        setActionMsg({
          type: 'error',
          text: err.response?.data?.error?.message || t('doctor.teleconsult.saveNotesBeforeEnding')
        });
        return;
      }
    }
    socket.emit('leave_teleconsult_room', { roomId: id });
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    const returnUrl = user?.role === 'doctor' ? '/doctor-portal?tab=desk' : '/patient-dashboard?tab=followups';
    navigate(returnUrl);
  };

  const formatTimer = (totalSec) => {
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '80px 20px', minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '40px', height: '40px', border: '3px solid var(--border)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite', marginBottom: '16px' }} />
        <h3 style={{ color: 'var(--color-heading)', margin: '0 0 6px 0' }}>{t('doctor.teleconsult.establishingWebrtcTeleconsultationBridge')}</h3>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('doctor.teleconsult.connectingSessionBridge')}</p>
      </div>
    );
  }

  if (joinError) {
    return (
      <div style={{ maxWidth: '640px', margin: '48px auto', padding: '24px' }}>
        <div className="card" data-testid="teleconsult-join-error" style={{ padding: '28px', backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', textAlign: 'center' }}>
          <AlertTriangle size={36} style={{ color: '#B45309', marginBottom: '12px' }} />
          <h2 style={{ margin: '0 0 8px 0', color: 'var(--color-heading)' }}>{t('doctor.teleconsult.teleconsultUnavailableTitle')}</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9375rem', marginBottom: '20px' }}>{joinError}</p>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => navigate(isDoctor ? '/doctor-portal?tab=desk' : '/patient-dashboard?tab=appointments')}
          >
            {t('doctor.teleconsult.returnToSchedule')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '20px 16px' }}>
      {sessionData?.demoMode && (
        <div
          data-testid="teleconsult-demo-banner"
          style={{
            backgroundColor: '#FEF3C7',
            border: '1px solid #F59E0B',
            color: '#92400E',
            padding: '10px 16px',
            borderRadius: '8px',
            marginBottom: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.8125rem',
            fontWeight: '700'
          }}
        >
          <span>{t('doctor.teleconsult.demoModeBanner')}</span>
        </div>
      )}
      {/* Header with Call Status & Timer */}
      <div
        className="card"
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border)',
          borderRadius: '8px',
          padding: '16px 24px',
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-blush-pink)',
              color: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Video size={22} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h1 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.teleconsult.teleconsultationRoom')} {sessionData?.referenceNumber || 'TC-202611-8841'}
              </h1>
              <span className="badge badge-pill badge-neutral" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: remoteConnected ? 'var(--status-success-solid)' : '#B77A32' }} />
                <span>{remoteConnected ? 'Peer Connected' : 'Teleconsult Session'}</span>
              </span>
            </div>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}> {t('doctor.teleconsult.consultationWith')} <strong lang="en">{sessionData?.peerName || sessionData?.participantName}</strong> {'•'} <span lang="en">{sessionData?.hospitalName || sessionData?.doctorProfile?.hospitalName || ''}</span>
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--color-pale-rose)',
              color: 'var(--color-heading)',
              border: '1px solid var(--border)',
              padding: '6px 14px',
              borderRadius: '6px',
              fontWeight: '700',
              fontSize: '0.875rem'
            }}
          >
            <Clock size={15} style={{ color: 'var(--color-primary)' }} />
            <span>{t('doctor.teleconsult.elapsed')} {formatTimer(timerSeconds)}</span>
          </div>

          <button
            type="button"
            onClick={handleEndSession}
            className="btn btn-sm btn-danger"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '36px', borderRadius: '6px', padding: '0 16px' }}
          >
            <PhoneOff size={15} />
            <span>{t('doctor.teleconsult.endCall')}</span>
          </button>
        </div>
      </div>

      {/* Toast Alert Message */}
      {actionMsg && (
        <div
          role="alert"
          style={{
            padding: '12px 18px',
            borderRadius: '8px',
            marginBottom: '16px',
            fontSize: '0.875rem',
            fontWeight: '600',
            backgroundColor: actionMsg.type === 'success' ? 'var(--status-success-bg)' : 'var(--color-pale-rose)',
            color: actionMsg.type === 'success' ? 'var(--status-success-text)' : 'var(--color-heading)',
            border: `1px solid ${actionMsg.type === 'success' ? 'var(--status-success-accent)' : 'var(--border)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <span>{actionMsg.text}</span>
          <button onClick={() => setActionMsg(null)} aria-label={t('common:actions.closeDialog')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: '700' }}>
            {'×'}
          </button>
        </div>
      )}

      {/* Main Grid: Video Room (Left) + Clinical Desk (Right) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(360px, 1.25fr) minmax(320px, 1fr)', gap: '20px' }}>
        {/* LEFT COLUMN: WebRTC Dual-Feed Video Stage */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#1E1720',
              borderRadius: '8px',
              padding: '16px',
              position: 'relative',
              overflow: 'hidden',
              minHeight: '440px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between'
            }}
          >
            {/* Top Bar inside Video: Participant & Session Badge */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', backgroundColor: 'rgba(0,0,0,0.5)', padding: '4px 10px', borderRadius: '6px', backdropFilter: 'blur(4px)' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: remoteConnected ? '#477B67' : '#F59E0B' }} />
                <span style={{ color: '#FFFFFF', fontSize: '0.75rem', fontWeight: '700' }}>
                  {peerName || sessionData?.participantName}
                </span>
                {remoteConnected && (
                  <span style={{ color: '#A7F3D0', fontSize: '0.6875rem', fontWeight: '600' }}>{t('doctor.teleconsult.livePeer')}</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: 'rgba(0,0,0,0.5)', padding: '4px 10px', borderRadius: '6px', backdropFilter: 'blur(4px)', color: '#FFFFFF', fontSize: '0.7rem' }}>
                <ShieldCheck size={13} style={{ color: 'var(--color-primary)' }} />
                <span>{t('doctor.teleconsult.teleconsultSessionLabel')}</span>
              </div>
            </div>

            {/* Remote Video Stream or Avatar Standby */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#29252A',
                overflow: 'hidden'
              }}
            >
              {/* Real WebRTC Remote Video Element */}
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: remoteConnected ? 'block' : 'none'
                }}
              />

              {/* Standby Card when remote stream is waiting or camera inactive */}
              {!remoteConnected && (
                <div style={{ textAlign: 'center', color: '#FFFFFF', padding: '20px', zIndex: 5 }}>
                  <div
                    style={{
                      width: '90px',
                      height: '90px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--color-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 16px auto'
                    }}
                  >
                    <User size={48} color="#FFFFFF" />
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '800' }}>
                    {peerName || sessionData?.participantName}
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: '#E8E3E5', marginTop: '4px' }}>
                    {peerName ? 'Peer joined session' : t('doctor.teleconsult.waitingForAttendeeToJoin')}
                  </div>
                </div>
              )}
            </div>

            {/* Doctor's Local Stream (Picture-in-Picture) */}
            <div
              style={{
                position: 'absolute',
                bottom: '80px',
                right: '16px',
                width: '160px',
                height: '110px',
                borderRadius: '8px',
                overflow: 'hidden',
                border: '2px solid rgba(255,255,255,0.3)',
                backgroundColor: '#000000',
                zIndex: 20
              }}
            >
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: videoEnabled && streamActive ? 'block' : 'none',
                  transform: 'scaleX(-1)'
                }}
              />
              {(!videoEnabled || !streamActive) && (
                <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', backgroundColor: '#3B2033', fontSize: '0.75rem', fontWeight: '700', padding: '0 6px', textAlign: 'center' }}>
                  <Stethoscope size={24} style={{ marginBottom: '4px', color: 'var(--color-primary)' }} />
                  <span lang="en">{(isDoctor ? (doctorIdentity?.name || user?.fullName) : user?.fullName) || 'Participant'}</span>
                </div>
              )}
              <div style={{ position: 'absolute', bottom: '4px', left: '6px', fontSize: '0.65rem', color: '#FFFFFF', backgroundColor: 'rgba(0,0,0,0.6)', padding: '1px 6px', borderRadius: '4px' }}> {t('doctor.teleconsult.you')}{videoEnabled ? t('doctor.teleconsult.camOn') : t('doctor.teleconsult.camOff')})
              </div>
            </div>

            {/* Video Controls Floating Toolbar */}
            <div
              style={{
                zIndex: 30,
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '12px',
                backgroundColor: 'rgba(0,0,0,0.6)',
                backdropFilter: 'blur(8px)',
                padding: '10px 18px',
                borderRadius: '6px',
                width: 'fit-content',
                margin: '0 auto'
              }}
            >
              <button
                type="button"
                onClick={toggleAudio}
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: audioEnabled ? 'rgba(255,255,255,0.2)' : '#C44752',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title={audioEnabled ? t('doctor.teleconsult.muteMicrophone') : t('doctor.teleconsult.unmuteMicrophone')}
              >
                {audioEnabled ? <Mic size={18} /> : <MicOff size={18} />}
              </button>

              <button
                type="button"
                onClick={toggleVideo}
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: videoEnabled ? 'rgba(255,255,255,0.2)' : '#C44752',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title={videoEnabled ? t('doctor.teleconsult.stopVideo') : t('doctor.teleconsult.startVideo')}
              >
                {videoEnabled ? <Video size={18} /> : <VideoOff size={18} />}
              </button>

              <button
                type="button"
                onClick={toggleScreenShare}
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: isScreenSharing ? 'var(--color-primary)' : 'rgba(255,255,255,0.2)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title={isScreenSharing ? t('doctor.teleconsult.stopScreenShare') : t('doctor.teleconsult.shareScreen')}
              >
                <Monitor size={18} />
              </button>

              <button
                type="button"
                onClick={handleEndSession}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: '#C44752',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title={t('doctor.teleconsult.concludeVisit')}
              >
                <PhoneOff size={20} />
              </button>
            </div>
          </div>

          {/* Real-time Patient Vitals Strip */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '16px 20px',
              display: 'flex',
              justifyContent: 'space-around',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px'
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('doctor.teleconsult.bloodPressure')}</span>
              <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '2px' }}>
                {sessionData?.vitals?.bp || '—'}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('doctor.teleconsult.heartRate')}</span>
              <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-primary)', marginTop: '2px' }}>
                {sessionData?.vitals?.pulse || '—'}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('doctor.teleconsult.oxygenSpo2')}</span>
              <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--status-success-solid)', marginTop: '2px' }}>
                {sessionData?.vitals?.spO2 || '—'}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('doctor.teleconsult.temperature')}</span>
              <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '2px' }}>
                {sessionData?.vitals?.temp || '—'}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Clinical Desk (SOAP Notes, e-Prescription, Vault Records) */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: 0,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          {/* Clinical Desk Tabs Header */}
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', backgroundColor: '#FAF6F7', overflowX: 'auto' }}>
            {isDoctor ? (
              <button
                type="button"
                onClick={() => setActiveTab('notes')}
                style={{
                  flex: 1,
                  padding: '14px 10px',
                  border: 'none',
                  backgroundColor: activeTab === 'notes' ? '#FFFFFF' : 'transparent',
                  borderBottom: activeTab === 'notes' ? '2px solid var(--color-primary)' : 'none',
                  color: activeTab === 'notes' ? 'var(--color-primary)' : 'var(--text-muted)',
                  fontWeight: '700',
                  fontSize: '0.8125rem',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              > {t('doctor.teleconsult.soapNotes')} </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('doctor_info')}
                style={{
                  flex: 1,
                  padding: '14px 10px',
                  border: 'none',
                  backgroundColor: activeTab === 'doctor_info' ? '#FFFFFF' : 'transparent',
                  borderBottom: activeTab === 'doctor_info' ? '2px solid var(--color-primary)' : 'none',
                  color: activeTab === 'doctor_info' ? 'var(--color-primary)' : 'var(--text-muted)',
                  fontWeight: '700',
                  fontSize: '0.8125rem',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              > {t('doctor.teleconsult.attendingPhysician')} </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('prescription')}
              style={{
                flex: 1,
                padding: '14px 10px',
                border: 'none',
                backgroundColor: activeTab === 'prescription' ? '#FFFFFF' : 'transparent',
                borderBottom: activeTab === 'prescription' ? '2px solid var(--color-primary)' : 'none',
                color: activeTab === 'prescription' ? 'var(--color-primary)' : 'var(--text-muted)',
                fontWeight: '700',
                fontSize: '0.8125rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            > {t('doctor.teleconsult.ePrescription')}{prescriptions.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              style={{
                flex: 1,
                padding: '14px 10px',
                border: 'none',
                backgroundColor: activeTab === 'chat' ? '#FFFFFF' : 'transparent',
                borderBottom: activeTab === 'chat' ? '2px solid var(--color-primary)' : 'none',
                color: activeTab === 'chat' ? 'var(--color-primary)' : 'var(--text-muted)',
                fontWeight: '700',
                fontSize: '0.8125rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            > {t('doctor.teleconsult.liveChat')}{chatMessages.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('vault')}
              style={{
                flex: 1,
                padding: '14px 10px',
                border: 'none',
                backgroundColor: activeTab === 'vault' ? '#FFFFFF' : 'transparent',
                borderBottom: activeTab === 'vault' ? '2px solid var(--color-primary)' : 'none',
                color: activeTab === 'vault' ? 'var(--color-primary)' : 'var(--text-muted)',
                fontWeight: '700',
                fontSize: '0.8125rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {isDoctor ? t('doctor.teleconsult.patientVault') : t('doctor.teleconsult.myRecords')}
            </button>
          </div>

          <div style={{ padding: '20px', flex: 1, display: 'flex', flexDirection: 'column' }}>
            {/* DOCTOR VIEW: SOAP CLINICAL NOTES */}
            {isDoctor && activeTab === 'notes' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.teleconsult.physicianAssessmentProgressNotes')} </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '700' }}>
                    {saveStatus === 'Saved' ? t('doctor.teleconsult.savedOnServer') : t('doctor.teleconsult.unsavedStatus')}
                  </span>
                </div>

                <textarea
                  rows="12"
                  data-testid="teleconsult-notes-textarea"
                  value={notesContent}
                  placeholder={t('doctor.portal.enterClinicalNotesPlaceholder')}
                  onChange={(e) => {
                    setNotesContent(e.target.value);
                    setSaveStatus('Unsaved');
                  }}
                  style={{
                    width: '100%',
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    fontSize: '0.8125rem',
                    fontFamily: 'monospace',
                    lineHeight: '1.5',
                    color: 'var(--color-heading)',
                    backgroundColor: '#FAF6F7',
                    resize: 'vertical'
                  }}
                />

                <div style={{ padding: '12px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '8px', fontSize: '0.75rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: '700', color: 'var(--color-heading)' }}>
                    <input
                      type="checkbox"
                      checked={recommendInPerson}
                      onChange={(e) => setRecommendInPerson(e.target.checked)}
                      style={{ accentColor: 'var(--color-primary)' }}
                    />
                    <span>{t('doctor.teleconsult.flagForPhysicalExaminationFollow')}</span>
                  </label>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: 'auto' }}>
                  <button
                    type="button"
                    data-testid="teleconsult-save-notes-btn"
                    disabled={noteSaving}
                    onClick={handleSaveNotes}
                    className="btn btn-sm btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Save size={14} />
                    <span>{noteSaving ? t('doctor.portal.savingLabel') : t('doctor.teleconsult.commitClinicalNotes')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* PATIENT VIEW: ATTENDING PHYSICIAN PROFILE */}
            {!isDoctor && activeTab === 'doctor_info' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ padding: '16px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '8px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '8px', backgroundColor: 'var(--color-blush-pink)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '800', fontSize: '1.125rem' }}>
                      DR
                    </div>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                        {sessionData?.doctorProfile?.name || sessionData?.participantName || 'Attending Physician'}
                      </h4>
                      <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--color-primary)', fontWeight: '700' }}>
                        {sessionData?.doctorProfile?.specialty || ''}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.8125rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '6px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('doctor.teleconsult.hospital')}</span>
                      <span style={{ fontWeight: '700', color: 'var(--color-heading)' }} lang="en">{sessionData?.doctorProfile?.hospitalName || sessionData?.hospitalName || '—'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '6px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('doctor.teleconsult.councilRegNo')}</span>
                      <span style={{ fontFamily: 'monospace', fontWeight: '700' }} lang="en">{sessionData?.doctorProfile?.regNumber || '—'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '6px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('doctor.teleconsult.degrees')}</span>
                      <span style={{ fontWeight: '600' }} lang="en">{sessionData?.doctorProfile?.qualifications || '—'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '6px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('doctor.teleconsult.clinicRoom')}</span>
                      <span style={{ fontWeight: '700', color: 'var(--color-primary)' }}>
                        {sessionData?.doctorProfile?.opdRoom || sessionData?.doctorProfile?.department || '—'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('doctor.teleconsult.status')}</span>
                      <span className={`badge badge-pill ${sessionData?.doctorProfile?.verificationStatus === 'VERIFIED' ? 'badge-success' : 'badge-neutral'}`}>
                        {sessionData?.doctorProfile?.verificationBadgeText || sessionData?.doctorVerificationBadge || 'Demo, not verified'}
                      </span>
                    </div>
                  </div>
                </div>

                {sessionData?.waitingMessage && (
                  <div style={{ padding: '14px', backgroundColor: '#FAF6F7', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>{t('doctor.teleconsult.sessionStatusLabel')}</span>
                    <p style={{ margin: '6px 0 0 0', fontSize: '0.8125rem', color: 'var(--text)', lineHeight: '1.5' }}>{sessionData.waitingMessage}</p>
                  </div>
                )}
              </div>
            )}

            {/* TAB: DIGITAL E-PRESCRIPTION PAD (Shared between Doctor and Patient) */}
            {activeTab === 'prescription' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <span style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                      {isDoctor ? t('doctor.teleconsult.activeMedicationRegimen') : t('doctor.teleconsult.prescribedMedicationsForThisVisit')}
                    </span>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('doctor.teleconsult.prescriptionRef')} {sessionData?.referenceNumber || 'DRAFT'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      generatePrescriptionPDF(
                        {
                          id: id,
                          patientProfileId: sessionData?.patientProfileId,
                          rxNumber: sessionData?.referenceNumber || 'DRAFT',
                          patientName: isDoctor ? (sessionData?.patientName || sessionData?.peerName || 'Patient') : (user?.fullName || 'Patient'),
                          patientAge: sessionData?.patientAgeDisplay || '',
                          date: formatDate(new Date(), { lng: 'en' }),
                          diagnosis: notesContent.split('\n')[0]?.trim() || 'Not recorded',
                          vitals: sessionData?.vitals || null,
                          medications: prescriptions.map((p) => ({
                            name: p.drug,
                            dose: p.dose,
                            freq: p.freq,
                            duration: p.duration
                          }))
                        },
                        {
                          fullName: doctorIdentity?.name || sessionData?.doctorProfile?.name || user?.fullName || 'Attending Physician',
                          qualifications: doctorIdentity?.qualifications || sessionData?.doctorProfile?.qualifications || '',
                          regNumber: doctorIdentity?.regNumber || sessionData?.doctorProfile?.regNumber || '',
                          councilName: doctorIdentity?.councilName || sessionData?.doctorProfile?.councilName || '',
                          department: doctorIdentity?.opdRoom || doctorIdentity?.department || sessionData?.doctorProfile?.department || '',
                          hospitalName: doctorIdentity?.hospital?.name || doctorIdentity?.hospitalName || sessionData?.doctorProfile?.hospitalName || ''
                        }
                      );
                      setActionMsg({ type: 'success', text: 'Downloaded demonstration prescription PDF.' });
                    }}
                    className="btn btn-sm btn-outline"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  >
                    <Download size={13} />
                    <span>{t('doctor.teleconsult.downloadPrescriptionPdf')}</span>
                  </button>
                </div>

                {/* Medication Items List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '200px', overflowY: 'auto' }}>
                  {prescriptions.length === 0 ? (
                    <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                      {t('doctor.portal.noMedicationsAddedYet')}
                    </div>
                  ) : (
                    prescriptions.map((med) => (
                      <div
                        key={med.id}
                        style={{
                          padding: '10px 12px',
                          backgroundColor: '#FAF6F7',
                          borderRadius: '8px',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center'
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                            {med.drug}{med.dose ? ` (${med.dose})` : ''}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {[med.freq, med.duration].filter(Boolean).join(' • ')}
                          </div>
                        </div>
                        {isDoctor && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMedication(med.id)}
                            style={{ background: 'none', border: 'none', color: 'var(--status-critical-solid)', cursor: 'pointer', padding: '4px' }}
                            title={t('doctor.teleconsult.removeMedication')}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* DOCTOR ONLY: Add Drug Form */}
                {isDoctor && (
                  <form onSubmit={handleAddMedication} style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--border)', paddingTop: '14px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' }}>
                      <input
                        type="text"
                        placeholder={t('doctor.teleconsult.medicationNameEGTab')}
                        value={newDrug}
                        onChange={(e) => setNewDrug(e.target.value)}
                        style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                        required
                      />
                      <input
                        type="text"
                        placeholder={t('doctor.teleconsult.dose5mg')}
                        value={newDose}
                        onChange={(e) => setNewDose(e.target.value)}
                        style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <select
                        value={newFreq}
                        onChange={(e) => setNewFreq(e.target.value)}
                        style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                      >
                        <option value="">{t('doctor.teleconsult.selectFrequencyPlaceholder')}</option>
                        <option value="1-0-0 (Morning)">{t('doctor.teleconsult.k100Morning')}</option>
                        <option value="0-0-1 (Night)">{t('doctor.teleconsult.k001Night')}</option>
                        <option value="1-0-1 (Morning & Night)">{t('doctor.teleconsult.k101MorningNight')}</option>
                        <option value="1-1-1 (Thrice Daily)">{t('doctor.teleconsult.k111ThriceDaily')}</option>
                        <option value="SOS (When Needed)">{t('doctor.teleconsult.sosWhenNeeded')}</option>
                      </select>
                      <input
                        type="text"
                        placeholder={t('doctor.teleconsult.durationEG30Days')}
                        value={newDuration}
                        onChange={(e) => setNewDuration(e.target.value)}
                        style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                      />
                    </div>

                    <button
                      type="submit"
                      className="btn btn-sm btn-outline"
                      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                    >
                      <Plus size={14} />
                      <span>{t('doctor.teleconsult.addToPrescription')}</span>
                    </button>
                  </form>
                )}

                {isDoctor && (
                  <button
                    type="button"
                    data-testid="teleconsult-save-rx-btn"
                    onClick={handleSaveAndShareRx}
                    className="btn btn-sm btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '6px' }}
                  >
                    <Send size={14} />
                    <span>{t('doctor.teleconsult.saveShareRxToPatient')}</span>
                  </button>
                )}
              </div>
            )}

            {/* TAB: LIVE CHAT (Shared Messaging between Doctor and Patient) */}
            {activeTab === 'chat' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '320px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.teleconsult.inConsultationSecureMessaging')} </span>
                  <span className="badge badge-pill badge-neutral">{t('doctor.teleconsult.teleconsultSessionLabel')}</span>
                </div>

                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    padding: '12px',
                    backgroundColor: '#FAF6F7',
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    overflowY: 'auto',
                    maxHeight: '240px'
                  }}
                >
                  {chatMessages.map((msg, idx) => {
                    const isMe = (isDoctor && msg.sender === 'doctor') || (!isDoctor && msg.sender === 'patient');
                    return (
                      <div
                        key={idx}
                        style={{
                          alignSelf: isMe ? 'flex-end' : 'flex-start',
                          maxWidth: '80%',
                          padding: '10px 14px',
                          borderRadius: '8px',
                          backgroundColor: isMe ? 'var(--color-primary)' : '#FFFFFF',
                          color: isMe ? '#FFFFFF' : 'var(--color-heading)',
                          border: isMe ? 'none' : '1px solid var(--border)'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '0.6875rem', opacity: 0.85, marginBottom: '2px' }}>
                          <span style={{ fontWeight: '700' }}>{msg.name}</span>
                          <span>{msg.time}</span>
                        </div>
                        <div style={{ fontSize: '0.8125rem', lineHeight: '1.4' }}>{msg.text}</div>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleSendChat} style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={t('doctor.teleconsult.typeAClinicalMessage')}
                    style={{ flex: 1, height: '40px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                  />
                  <button
                    type="submit"
                    className="btn btn-sm btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '0 16px' }}
                  >
                    <SendHorizontal size={14} />
                    <span>{t('doctor.teleconsult.send')}</span>
                  </button>
                </form>
              </div>
            )}

            {/* TAB: HEALTH VAULT RECORDS */}
            {activeTab === 'vault' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} data-testid="teleconsult-vault-tab">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {isDoctor ? t('doctor.teleconsult.patientDiagnosticHistory') : t('doctor.teleconsult.myHealthVaultDocuments')}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={fetchVaultForRoom}
                    style={{ fontSize: '0.75rem', padding: '4px 8px' }}
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
                {vaultLoading ? (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', padding: '12px 0' }}>
                    {t('doctor.portal.loadingVaultRecords')}
                  </div>
                ) : vaultError ? (
                  <div
                    data-testid="teleconsult-vault-denied"
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      backgroundColor: '#FFF5F5',
                      border: '1px solid #FECACA',
                      color: '#991B1B',
                      fontSize: '0.8125rem',
                      fontWeight: '600'
                    }}
                  >
                    {vaultError}
                  </div>
                ) : vaultRecords.length === 0 ? (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', padding: '12px 0' }}>
                    {t('doctor.portal.noVaultRecordsUploaded')}
                  </div>
                ) : (
                  vaultRecords.map((rec) => (
                    <div
                      key={rec._id || rec.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: '#FAF6F7',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.8125rem'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{rec.title || rec.fileName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {rec.category} {'•'} {rec.recordDate ? formatDate(rec.recordDate) : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const dlRes = await api.get(`/vault/records/${rec._id || rec.id}/download-url`);
                            const url = dlRes.data?.data?.downloadUrl;
                            if (url) window.open(url, '_blank', 'noopener,noreferrer');
                          } catch (dlErr) {
                            setVaultError(dlErr.response?.data?.error?.message || t('doctor.portal.consentRequiredForVault'));
                          }
                        }}
                        className="btn btn-sm btn-outline"
                        style={{ fontSize: '0.75rem', padding: '4px 8px' }}
                      > {t('doctor.teleconsult.view')} </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
