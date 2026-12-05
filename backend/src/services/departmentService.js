const Hospital = require('../models/Hospital');
const Doctor = require('../models/Doctor');
const AuditLog = require('../models/AuditLog');
const { DEPARTMENT_STATUS } = require('../constants/statuses');
const { deriveDoctorStage } = require('../utils/adminDto');
const { computeTwoStageSummary } = require('../utils/doctorVerification');
const { invalidatePublicSearchCache } = require('../utils/publicCache');

function normalizeDeptStatus(raw) {
  const s = String(raw || '').trim().toUpperCase();
  return s === DEPARTMENT_STATUS.INACTIVE ? DEPARTMENT_STATUS.INACTIVE : DEPARTMENT_STATUS.ACTIVE;
}

function getDoctorDeptSet(doc) {
  const rawList =
    Array.isArray(doc?.departments) && doc.departments.length > 0
      ? doc.departments
      : [doc?.department || doc?.specialty];
  return new Set(rawList.map((d) => String(d || '').trim().toLowerCase()).filter(Boolean));
}

function buildDefaultDeptCode(name) {
  const letters = String(name || 'DEPT')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  return letters.slice(0, 4).padEnd(4, 'X');
}

function buildBaselineDepartmentsFromHospital(hospital, activeDoctors) {
  const namesSet = new Map();
  const addName = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!namesSet.has(key)) namesSet.set(key, clean);
  };

  if (Array.isArray(hospital?.departments)) {
    hospital.departments.forEach(addName);
  }
  for (const doc of activeDoctors || []) {
    if (Array.isArray(doc.departments) && doc.departments.length > 0) {
      doc.departments.forEach(addName);
    } else {
      addName(doc.department || doc.specialty);
    }
  }

  let seq = 1;
  const list = [];
  for (const [, cleanName] of namesSet.entries()) {
    const firstAssigned = (activeDoctors || []).find((d) =>
      getDoctorDeptSet(d).has(cleanName.toLowerCase())
    );
    list.push({
      id: `dept-${buildDefaultDeptCode(cleanName).toLowerCase()}-${seq}`,
      name: cleanName,
      code: buildDefaultDeptCode(cleanName),
      hod: firstAssigned ? firstAssigned.name : 'Unassigned',
      opdRooms: firstAssigned?.opdRoom || `OPD-${100 + seq}`,
      status: DEPARTMENT_STATUS.ACTIVE
    });
    seq += 1;
  }
  return list;
}

function syncHospitalDepartmentsField(hospital, deptList) {
  const activeNames = deptList
    .filter((d) => normalizeDeptStatus(d.status) === DEPARTMENT_STATUS.ACTIVE)
    .map((d) => String(d.name || '').trim())
    .filter(Boolean);
  hospital.departments = [...new Set(activeNames)];
  hospital.workspaceData = {
    ...(hospital.workspaceData || {}),
    departments: deptList
  };
  hospital.markModified('workspaceData');
}

class DepartmentService {
  async getHospitalDepartmentsSummary(hospitalId, { hospitalDoc = null, doctorsList = null } = {}) {
    const [hospital, doctors] = await Promise.all([
      hospitalDoc
        ? Promise.resolve(hospitalDoc)
        : Hospital.findById(hospitalId).select('name departments workspaceData').lean(),
      doctorsList
        ? Promise.resolve(doctorsList)
        : Doctor.find({ hospitalId })
            .select('name specialty department departments opdRoom isActive isOnDuty verificationStatus reviewStage employmentConfirmedAt registrationCheckedAt verifiedAt')
            .lean()
    ]);

    if (!hospital) {
      const err = new Error('Hospital not found.');
      err.code = 'HOSPITAL_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const activeDoctors = doctors.filter((d) => d.isActive !== false);
    const rawSaved = Array.isArray(hospital.workspaceData?.departments)
      ? hospital.workspaceData.departments
      : null;

    const baseList =
      rawSaved !== null
        ? rawSaved.map((d, idx) => ({
            id: d.id || `dept-${idx + 1}`,
            name: String(d.name || '').trim(),
            code: String(d.code || buildDefaultDeptCode(d.name)).toUpperCase(),
            hod: String(d.hod || 'Unassigned').trim(),
            opdRooms: String(d.opdRooms || '').trim(),
            status: normalizeDeptStatus(d.status)
          }))
        : buildBaselineDepartmentsFromHospital(hospital, activeDoctors);

    // Count distinct doctors per department & compute unique hospital-wide summary
    const associatedDoctorIds = new Set();
    const activeDeptNorms = new Set(
      baseList
        .filter((d) => d.status === DEPARTMENT_STATUS.ACTIVE)
        .map((d) => d.name.toLowerCase())
    );

    const departments = baseList.map((dept) => {
      const norm = dept.name.toLowerCase();
      const assignedIds = new Set();
      let verifiedCount = 0;
      let pendingCount = 0;
      const assignedDoctorNames = [];

      for (const doc of activeDoctors) {
        const docDepts = getDoctorDeptSet(doc);
        if (docDepts.has(norm)) {
          const docIdStr = String(doc._id);
          if (!assignedIds.has(docIdStr)) {
            assignedIds.add(docIdStr);
            assignedDoctorNames.push({ id: doc._id, name: doc.name, specialty: doc.specialty });
            const st = deriveDoctorStage(doc, computeTwoStageSummary(doc));
            if (st === 'REGISTRATION_CHECKED') verifiedCount += 1;
            else if (st === 'EMPLOYMENT_CONFIRMED' || st === 'AWAITING_EMPLOYMENT') pendingCount += 1;
            if (activeDeptNorms.has(norm)) {
              associatedDoctorIds.add(docIdStr);
            }
          }
        }
      }

      return {
        ...dept,
        doctorCount: assignedIds.size,
        verifiedDoctorCount: verifiedCount,
        pendingDoctorCount: pendingCount,
        assignedDoctors: assignedDoctorNames
      };
    });

    let verifiedDoctors = 0;
    let pendingVerificationDoctors = 0;
    let rejectedDoctors = 0;
    for (const doc of activeDoctors) {
      const st = deriveDoctorStage(doc, computeTwoStageSummary(doc));
      if (st === 'REGISTRATION_CHECKED') verifiedDoctors += 1;
      else if (st === 'REJECTED') rejectedDoctors += 1;
      else pendingVerificationDoctors += 1;
    }

    return {
      departments,
      summary: {
        activeDepartmentsCount: departments.filter((d) => d.status === DEPARTMENT_STATUS.ACTIVE).length,
        totalDepartmentsCount: departments.length,
        uniqueDoctorsTotal: activeDoctors.length,
        inactiveDoctorsTotal: doctors.length - activeDoctors.length,
        verifiedDoctors,
        pendingVerificationDoctors,
        rejectedDoctors,
        departmentAssociatedDoctors: associatedDoctorIds.size
      }
    };
  }

  async createDepartment(hospitalId, { name, code, hod = 'Unassigned', opdRooms = '' }, actor) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      const err = new Error('Department name is required.');
      err.code = 'VALIDATION_FAILED';
      err.statusCode = 422;
      throw err;
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      const err = new Error('Hospital not found.');
      err.code = 'HOSPITAL_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const { departments } = await this.getHospitalDepartmentsSummary(hospitalId);
    const exists = departments.some((d) => d.name.toLowerCase() === cleanName.toLowerCase());
    if (exists) {
      const err = new Error(`Department "${cleanName}" already exists in this hospital.`);
      err.code = 'DUPLICATE_DEPARTMENT';
      err.statusCode = 409;
      throw err;
    }

    const entry = {
      id: `dept-${Date.now()}`,
      name: cleanName,
      code: String(code || buildDefaultDeptCode(cleanName)).trim().toUpperCase(),
      hod: String(hod || 'Unassigned').trim(),
      opdRooms: String(opdRooms || '').trim(),
      status: DEPARTMENT_STATUS.ACTIVE
    };

    const nextList = [
      entry,
      ...departments.map((d) => ({
        id: d.id,
        name: d.name,
        code: d.code,
        hod: d.hod,
        opdRooms: d.opdRooms,
        status: d.status
      }))
    ];

    syncHospitalDepartmentsField(hospital, nextList);
    await hospital.save();
    invalidatePublicSearchCache();

    if (actor) {
      await AuditLog.create({
        eventType: 'DEPARTMENT_CREATED',
        actorId: actor._id,
        actorRole: actor.role,
        hospitalId,
        resourceType: 'Hospital',
        resourceId: String(hospitalId),
        action: 'CREATE_DEPARTMENT',
        status: 'ALLOWED',
        afterState: { departmentName: entry.name, code: entry.code }
      });
    }

    return this.getHospitalDepartmentsSummary(hospitalId);
  }

  async updateDepartment(hospitalId, deptId, updates, actor) {
    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      const err = new Error('Hospital not found.');
      err.code = 'HOSPITAL_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const { departments } = await this.getHospitalDepartmentsSummary(hospitalId);
    const targetIdx = departments.findIndex(
      (d) => String(d.id) === String(deptId) || d.name.toLowerCase() === String(deptId).toLowerCase()
    );
    if (targetIdx === -1) {
      const err = new Error('Department not found in this hospital.');
      err.code = 'DEPARTMENT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const target = departments[targetIdx];
    const nextStatus =
      updates.status !== undefined ? normalizeDeptStatus(updates.status) : target.status;

    // Part 4.2: block deactivating a department with assigned active doctors
    if (nextStatus === DEPARTMENT_STATUS.INACTIVE && target.doctorCount > 0) {
      const err = new Error(
        `Cannot deactivate "${target.name}" while ${target.doctorCount} active doctor(s) are assigned. Reassign or remove doctor assignments first.`
      );
      err.code = 'DEPARTMENT_HAS_ACTIVE_DOCTORS';
      err.statusCode = 409;
      err.details = { doctorCount: target.doctorCount, departmentName: target.name };
      throw err;
    }

    const nextList = departments.map((d, i) => {
      if (i !== targetIdx) {
        return { id: d.id, name: d.name, code: d.code, hod: d.hod, opdRooms: d.opdRooms, status: d.status };
      }
      return {
        id: d.id,
        name: updates.name !== undefined ? String(updates.name).trim() : d.name,
        code: updates.code !== undefined ? String(updates.code).trim().toUpperCase() : d.code,
        hod: updates.hod !== undefined ? String(updates.hod).trim() : d.hod,
        opdRooms: updates.opdRooms !== undefined ? String(updates.opdRooms).trim() : d.opdRooms,
        status: nextStatus
      };
    });

    syncHospitalDepartmentsField(hospital, nextList);
    await hospital.save();
    invalidatePublicSearchCache();

    if (actor) {
      await AuditLog.create({
        eventType: 'DEPARTMENT_UPDATED',
        actorId: actor._id,
        actorRole: actor.role,
        hospitalId,
        resourceType: 'Hospital',
        resourceId: String(hospitalId),
        action: 'UPDATE_DEPARTMENT',
        status: 'ALLOWED',
        beforeState: { departmentName: target.name, status: target.status },
        afterState: { departmentName: nextList[targetIdx].name, status: nextList[targetIdx].status }
      });
    }

    return this.getHospitalDepartmentsSummary(hospitalId);
  }

  async assignDoctorDepartments(hospitalId, doctorId, departmentsInput, actor) {
    const doctor = await Doctor.findOne({ _id: doctorId, hospitalId });
    if (!doctor) {
      const err = new Error('Doctor not found in this hospital.');
      err.code = 'DOCTOR_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const cleaned = Array.isArray(departmentsInput)
      ? [...new Set(departmentsInput.map((d) => String(d || '').trim()).filter(Boolean))]
      : [];

    const prevDepts = doctor.departments?.length ? [...doctor.departments] : [doctor.department];
    doctor.departments = cleaned;
    if (cleaned.length > 0) {
      doctor.department = cleaned[0];
    } else {
      doctor.department = 'Unassigned';
    }
    await doctor.save();

    if (actor) {
      await AuditLog.create({
        eventType: 'DOCTOR_DEPARTMENTS_UPDATED',
        actorId: actor._id,
        actorRole: actor.role,
        hospitalId,
        resourceType: 'Doctor',
        resourceId: String(doctor._id),
        action: 'ASSIGN_DOCTOR_DEPARTMENTS',
        status: 'ALLOWED',
        beforeState: { departments: prevDepts },
        afterState: { departments: doctor.departments }
      });
    }

    invalidatePublicSearchCache();
    return {
      doctor,
      summary: await this.getHospitalDepartmentsSummary(hospitalId)
    };
  }
}

module.exports = new DepartmentService();
