const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const authMiddleware = require('../middlewares/authMiddleware');
const rbacMiddleware = require('../middlewares/rbacMiddleware');
const tenantGuard = require('../middlewares/tenantGuard');

router.use(authMiddleware);
router.use(rbacMiddleware('hospital_admin', 'super_admin'));
router.use(tenantGuard());

router.get('/overview', (req, res, next) => adminController.getOverview(req, res, next));
router.get('/beds', (req, res, next) => adminController.getBeds(req, res, next));
router.post('/beds', (req, res, next) => adminController.recordBedReport(req, res, next));
router.get('/beds/:id', (req, res, next) => adminController.getBedById(req, res, next));
router.patch('/hospital-profile', (req, res, next) => adminController.updateHospitalProfile(req, res, next));
router.get('/appointments', (req, res, next) => adminController.getAppointments(req, res, next));
router.post('/appointments/export', (req, res, next) => adminController.recordAppointmentExport(req, res, next));
router.get('/appointments/:id', (req, res, next) => adminController.getAppointmentById(req, res, next));
router.patch('/appointments/:id/status', (req, res, next) => adminController.updateAppointmentStatus(req, res, next));
router.get('/reports', (req, res, next) => adminController.getReports(req, res, next));
router.post('/reports/export', (req, res, next) => adminController.exportReportsAudit(req, res, next));
router.get('/notifications', (req, res, next) => adminController.getNotifications(req, res, next));
router.patch('/notifications/read-all', (req, res, next) => adminController.markAllNotificationsRead(req, res, next));
router.patch('/notifications/:id/read', (req, res, next) => adminController.markNotificationRead(req, res, next));
router.get('/platform/overview', rbacMiddleware('super_admin'), (req, res, next) =>
  adminController.getPlatformOverview(req, res, next)
);
router.get('/doctors', (req, res, next) => adminController.getDoctors(req, res, next));
router.get('/doctors/:doctorId', (req, res, next) => adminController.getDoctorById(req, res, next));
router.post('/doctors', (req, res, next) => adminController.createDoctor(req, res, next));
router.patch('/doctors/:doctorId', (req, res, next) => adminController.updateDoctor(req, res, next));
router.patch('/doctors/:doctorId/schedule-config', (req, res, next) =>
  adminController.updateDoctorScheduleConfig(req, res, next)
);
router.post('/doctors/:doctorId/generate-slots', (req, res, next) =>
  adminController.generateDoctorSlots(req, res, next)
);
router.post('/slots', (req, res, next) => adminController.createSlot(req, res, next));
router.get('/slots', (req, res, next) => adminController.getSlots(req, res, next));
router.patch('/slots/:slotId', (req, res, next) => adminController.updateSlotStatus(req, res, next));
router.post('/services', (req, res, next) => adminController.createService(req, res, next));
router.get('/services', (req, res, next) => adminController.getServices(req, res, next));
router.patch('/services/:serviceId', (req, res, next) => adminController.updateServiceStatus(req, res, next));
router.get('/departments', (req, res, next) => adminController.getDepartments(req, res, next));
router.post('/departments', (req, res, next) => adminController.createDepartment(req, res, next));
router.patch('/departments/:deptId', (req, res, next) => adminController.updateDepartment(req, res, next));
router.patch('/doctors/:doctorId/departments', (req, res, next) => adminController.assignDoctorDepartments(req, res, next));
router.get('/audit-logs', (req, res, next) => adminController.getAuditLogs(req, res, next));
router.get('/audit-logs/verify', (req, res, next) => adminController.verifyAuditChain(req, res, next));
router.post('/audit-logs/export', (req, res, next) => adminController.recordAuditExport(req, res, next));
router.get('/audit-logs/:id', (req, res, next) => adminController.getAuditLogById(req, res, next));
router.get('/leave-requests', (req, res, next) => adminController.getDoctorLeaveRequests(req, res, next));
router.get('/leave-requests/:id', (req, res, next) => adminController.getDoctorLeaveRequestById(req, res, next));
router.get('/leave-requests/:id/candidates', (req, res, next) =>
  adminController.getLeaveCoverCandidates(req, res, next)
);
router.patch('/leave-requests/:id/record', (req, res, next) =>
  adminController.recordDoctorLeaveFromRequest(req, res, next)
);
router.post('/leave-requests/:id/assign-cover', (req, res, next) =>
  adminController.assignLeaveCover(req, res, next)
);
router.patch('/leave-requests/:id/decline', (req, res, next) =>
  adminController.declineDoctorLeaveRequest(req, res, next)
);

// Doctor Credentialing & Multi-Stage Verification Routes
router.get('/doctors/:doctorId/documents', (req, res, next) =>
  adminController.getDoctorDocuments(req, res, next)
);
router.get('/doctors/:doctorId/documents/:docId/download-url', (req, res, next) =>
  adminController.requestDoctorDocumentDownloadUrl(req, res, next)
);
router.post('/doctors/:doctorId/verify-hospital', (req, res, next) =>
  adminController.verifyDoctorHospitalStage(req, res, next)
);
router.post('/doctors/:doctorId/verify-platform', (req, res, next) =>
  adminController.verifyDoctorPlatformStage(req, res, next)
);
router.post('/doctors/:doctorId/request-info', (req, res, next) =>
  adminController.requestDoctorAdditionalInfo(req, res, next)
);
router.post('/doctors/:doctorId/reject', (req, res, next) =>
  adminController.rejectDoctorVerification(req, res, next)
);
router.get('/workspace/:section', (req, res, next) =>
  adminController.getWorkspaceSection(req, res, next)
);
router.patch('/workspace/:section', (req, res, next) =>
  adminController.saveWorkspaceSection(req, res, next)
);

module.exports = router;
