import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Download, Edit2, Plus, Search, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import type { RouteRecord, StudentRecord, UserRecord } from '../types/models';
import { downloadCsv } from '../utils/csv';

export function StudentsPage() {
  const { staff } = useAuth();
  const [tab, setTab] = useState<'students' | 'parents'>('students');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [parents, setParents] = useState<UserRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);

  const [search, setSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [studentForm, setStudentForm] = useState({
    name: '',
    grade: '',
    section: '',
    defaultRouteId: '',
    defaultStopId: '',
    guardianIds: [] as string[],
    active: true,
  });

  const [parentModalOpen, setParentModalOpen] = useState(false);
  const [parentForm, setParentForm] = useState({
    displayName: '',
    email: '',
    phone: '',
    password: '',
  });
  const [inlineParentMode, setInlineParentMode] = useState(false);
  const [parentError, setParentError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!db || !staff) return;
    const unsubStudents = onSnapshot(
      query(collection(db, 'students'), where('schoolId', '==', staff.schoolId)),
      (snap) => {
        setStudents(
          snap.docs.map((d) => ({
            studentId: d.id,
            ...(d.data() as Omit<StudentRecord, 'studentId'>),
            guardianIds: Array.isArray(d.data().guardianIds) ? d.data().guardianIds : [],
          })),
        );
      },
    );
    const unsubParents = onSnapshot(
      query(
        collection(db, 'users'),
        where('schoolId', '==', staff.schoolId),
        where('role', '==', 'parent'),
      ),
      (snap) => {
        setParents(
          snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserRecord, 'uid'>) })),
        );
      },
    );
    const unsubRoutes = onSnapshot(
      query(collection(db, 'routes'), where('schoolId', '==', staff.schoolId)),
      (snap) => {
        setRoutes(
          snap.docs.map((d) => ({ routeId: d.id, ...(d.data() as Omit<RouteRecord, 'routeId'>) })),
        );
      },
    );
    return () => {
      unsubStudents();
      unsubParents();
      unsubRoutes();
    };
  }, [staff]);

  const routeMap = useMemo(() => new Map(routes.map((r) => [r.routeId, r])), [routes]);
  const parentMap = useMemo(() => new Map(parents.map((p) => [p.uid, p])), [parents]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter === 'active' && !s.active) return false;
      if (statusFilter === 'inactive' && s.active) return false;
      if (routeFilter === 'unlinked' && s.defaultRouteId) return false;
      if (routeFilter !== 'all' && routeFilter !== 'unlinked' && s.defaultRouteId !== routeFilter) {
        return false;
      }
      if (!q) return true;
      const routeName = s.defaultRouteId ? routeMap.get(s.defaultRouteId)?.name || '' : '';
      const guardianNames = s.guardianIds
        .map((id) => parentMap.get(id)?.displayName || '')
        .join(' ');
      return (
        s.name?.toLowerCase().includes(q) ||
        s.grade?.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        routeName.toLowerCase().includes(q) ||
        guardianNames.toLowerCase().includes(q)
      );
    });
  }, [students, search, routeFilter, statusFilter, routeMap, parentMap]);

  const selectedRouteStops = useMemo(() => {
    const route = routeMap.get(studentForm.defaultRouteId);
    return route?.stops ? [...route.stops].sort((a, b) => a.order - b.order) : [];
  }, [routeMap, studentForm.defaultRouteId]);

  const handleExportStudents = () => {
    downloadCsv(
      `bustrack-students-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Student ID', 'Name', 'Grade', 'Section', 'Route', 'Guardians', 'Status'],
      filteredStudents.map((s) => [
        s.studentId,
        s.name,
        s.grade || '',
        s.section || '',
        s.defaultRouteId ? routeMap.get(s.defaultRouteId)?.name || s.defaultRouteId : 'Unlinked',
        s.guardianIds.map((id) => parentMap.get(id)?.displayName || id).join('; '),
        s.active ? 'Active' : 'Inactive',
      ]),
    );
  };

  const openAddStudent = () => {
    setEditingStudent(null);
    setStudentForm({
      name: '',
      grade: '',
      section: '',
      defaultRouteId: '',
      defaultStopId: '',
      guardianIds: [],
      active: true,
    });
    setStudentModalOpen(true);
  };

  const openEditStudent = (s: StudentRecord) => {
    setEditingStudent(s);
    setStudentForm({
      name: s.name || '',
      grade: s.grade || '',
      section: s.section || '',
      defaultRouteId: s.defaultRouteId || '',
      defaultStopId: s.defaultStopId || '',
      guardianIds: s.guardianIds || [],
      active: s.active !== false,
    });
    setStudentModalOpen(true);
  };

  const handleSaveStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!db || !staff || !studentForm.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        schoolId: staff.schoolId,
        name: studentForm.name.trim(),
        grade: studentForm.grade.trim(),
        section: studentForm.section.trim(),
        defaultRouteId: studentForm.defaultRouteId || '',
        defaultStopId: studentForm.defaultStopId || '',
        guardianIds: studentForm.guardianIds,
        active: studentForm.active,
        updatedAt: serverTimestamp(),
      };
      if (editingStudent) {
        await updateDoc(doc(db, 'students', editingStudent.studentId), payload);
      } else {
        await addDoc(collection(db, 'students'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      // Sync non-terminal trips for affected route(s) via Express Admin SDK
      const routeIds = new Set<string>();
      if (payload.defaultRouteId) routeIds.add(payload.defaultRouteId);
      if (editingStudent?.defaultRouteId) routeIds.add(editingStudent.defaultRouteId);
      await Promise.all(
        Array.from(routeIds).map((routeId) =>
          apiRequest('/operations/sync/route-students', {
            method: 'POST',
            body: JSON.stringify({ routeId }),
          }).catch(() => undefined),
        ),
      );
      setStudentModalOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to save student.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudent = async (s: StudentRecord) => {
    if (!db || !window.confirm(`Delete student ${s.name}? Note: any recorded fee history stays archived.`)) return;
    try {
      await deleteDoc(doc(db, 'students', s.studentId));
      if (s.defaultRouteId) {
        await apiRequest('/operations/sync/route-students', {
          method: 'POST',
          body: JSON.stringify({ routeId: s.defaultRouteId }),
        }).catch(() => undefined);
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete student.');
    }
  };

  const handleCreateParent = async (e: FormEvent) => {
    e.preventDefault();
    setParentError(null);
    setSaving(true);
    try {
      const created = await apiRequest<{ uid: string }>('/users/provision', {
        method: 'POST',
        body: JSON.stringify({
          displayName: parentForm.displayName.trim(),
          email: parentForm.email.trim(),
          phone: parentForm.phone.trim(),
          password: parentForm.password,
          role: 'parent',
        }),
      });
      if (inlineParentMode) {
        setStudentForm((prev) => ({
          ...prev,
          guardianIds: prev.guardianIds.includes(created.uid)
            ? prev.guardianIds
            : [...prev.guardianIds, created.uid],
        }));
      }
      setParentForm({ displayName: '', email: '', phone: '', password: '' });
      setParentModalOpen(false);
      setInlineParentMode(false);
    } catch (err) {
      setParentError(
        err instanceof Error
          ? err.message
          : 'Failed to create parent account. Ensure the Express server is running with Firebase Admin configured.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap p-1 rounded-control bg-surface border border-surface-outline w-full sm:w-fit self-start">
          <button
            type="button"
            onClick={() => setTab('students')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold ${
              tab === 'students' ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Users className="h-4 w-4" />
            Students ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('parents')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold ${
              tab === 'parents' ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <UserPlus className="h-4 w-4" />
            Parents ({parents.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'students' && (
            <button
              type="button"
              onClick={handleExportStudents}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-semibold text-ink-primary"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (tab === 'students') openAddStudent();
              else {
                setInlineParentMode(false);
                setParentError(null);
                setParentModalOpen(true);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-sm font-semibold"
          >
            <Plus className="h-4 w-4" />
            Add {tab === 'students' ? 'Student' : 'Parent'}
          </button>
        </div>
      </div>

      {tab === 'students' && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
            <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, grade, route, or guardian..."
              className="w-full pl-9 pr-3 py-2 rounded-control border border-surface-outline bg-surface text-sm"
            />
          </div>
          <select
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
            className="px-3 py-2 rounded-control border border-surface-outline bg-surface text-sm"
          >
            <option value="all">All Routes</option>
            <option value="unlinked">Unlinked (No Route)</option>
            {routes.map((r) => (
              <option key={r.routeId} value={r.routeId}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-control border border-surface-outline bg-surface text-sm"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      )}

      <div className="bustrack-card overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'students' ? (
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-bg border-b border-surface-outline text-xs uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Grade / Section</th>
                  <th className="px-4 py-3 font-semibold">Default Route</th>
                  <th className="px-4 py-3 font-semibold">Guardians</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-outline">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-ink-secondary">
                      No students match your filters.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => (
                    <tr key={s.studentId} className="hover:bg-surface-bg/60">
                      <td className="px-4 py-3 font-medium text-ink-primary">{s.name}</td>
                      <td className="px-4 py-3 text-ink-secondary">
                        {[s.grade, s.section].filter(Boolean).join(' - ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        {s.defaultRouteId ? routeMap.get(s.defaultRouteId)?.name || 'Unknown' : 'Unlinked'}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary text-xs">
                        {s.guardianIds.length > 0
                          ? s.guardianIds.map((id) => parentMap.get(id)?.displayName || id).join(', ')
                          : 'None'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            s.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-ink-muted'
                          }`}
                        >
                          {s.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1">
                        <button type="button" onClick={() => openEditStudent(s)} className="p-1.5 rounded-lg text-ink-secondary hover:bg-primary-container hover:text-primary">
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => void handleDeleteStudent(s)} className="p-1.5 rounded-lg text-ink-secondary hover:bg-red-50 hover:text-status-error">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-bg border-b border-surface-outline text-xs uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Phone</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-outline">
                {parents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-ink-secondary">
                      No parent accounts yet. Click &ldquo;Add Parent&rdquo; to provision one via Express Admin SDK.
                    </td>
                  </tr>
                ) : (
                  parents.map((p) => (
                    <tr key={p.uid} className="hover:bg-surface-bg/60">
                      <td className="px-4 py-3 font-medium text-ink-primary">{p.displayName}</td>
                      <td className="px-4 py-3 text-ink-secondary">{p.email}</td>
                      <td className="px-4 py-3 text-ink-secondary tabular-nums">{p.phone || '—'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            p.active !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-ink-muted'
                          }`}
                        >
                          {p.active !== false ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Student Modal */}
      {studentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4">
          <form onSubmit={handleSaveStudent} className="bustrack-card w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingStudent ? 'Edit Student' : 'Add New Student'}
              </h3>
              <button type="button" onClick={() => setStudentModalOpen(false)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Student Name *</label>
              <input
                required
                value={studentForm.name}
                onChange={(e) => setStudentForm({ ...studentForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Grade</label>
                <input
                  value={studentForm.grade}
                  onChange={(e) => setStudentForm({ ...studentForm, grade: e.target.value })}
                  placeholder="e.g., 5"
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Section</label>
                <input
                  value={studentForm.section}
                  onChange={(e) => setStudentForm({ ...studentForm, section: e.target.value })}
                  placeholder="e.g., A"
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Default Route</label>
                <select
                  value={studentForm.defaultRouteId}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, defaultRouteId: e.target.value, defaultStopId: '' })
                  }
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                >
                  <option value="">None</option>
                  {routes.map((r) => (
                    <option key={r.routeId} value={r.routeId}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Default Stop</label>
                <select
                  value={studentForm.defaultStopId}
                  onChange={(e) => setStudentForm({ ...studentForm, defaultStopId: e.target.value })}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                  disabled={!studentForm.defaultRouteId}
                >
                  <option value="">None</option>
                  {selectedRouteStops.map((st) => (
                    <option key={st.stopId} value={st.stopId}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium">Linked Parents / Guardians</label>
                <button
                  type="button"
                  onClick={() => {
                    setInlineParentMode(true);
                    setParentError(null);
                    setParentModalOpen(true);
                  }}
                  className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Create New Parent
                </button>
              </div>
              <div className="max-h-32 overflow-y-auto border border-surface-outline rounded-control p-2 space-y-1.5">
                {parents.length === 0 ? (
                  <p className="text-xs text-ink-muted p-1">No parents registered yet.</p>
                ) : (
                  parents.map((p) => (
                    <label key={p.uid} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={studentForm.guardianIds.includes(p.uid)}
                        onChange={(e) => {
                          setStudentForm((prev) => ({
                            ...prev,
                            guardianIds: e.target.checked
                              ? [...prev.guardianIds, p.uid]
                              : prev.guardianIds.filter((id) => id !== p.uid),
                          }));
                        }}
                      />
                      <span className="font-medium text-ink-primary">{p.displayName}</span>
                      <span className="text-ink-muted">({p.email})</span>
                    </label>
                  ))
                )}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={studentForm.active}
                onChange={(e) => setStudentForm({ ...studentForm, active: e.target.checked })}
              />
              Active student
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setStudentModalOpen(false)} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Student'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Parent Provisioning Modal */}
      {parentModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink-primary/40 p-4">
          <form onSubmit={handleCreateParent} className="bustrack-card w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">Create Parent Account</h3>
              <button type="button" onClick={() => setParentModalOpen(false)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-ink-secondary">
              Creates a Firebase Auth account cleanly through the Express Admin SDK without signing you out.
            </p>
            {parentError && (
              <div className="p-3 rounded-control bg-red-50 border border-red-200 text-xs text-red-700">
                {parentError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Full Name *</label>
              <input
                required
                value={parentForm.displayName}
                onChange={(e) => setParentForm({ ...parentForm, displayName: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input
                type="email"
                required
                value={parentForm.email}
                onChange={(e) => setParentForm({ ...parentForm, email: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Phone</label>
                <input
                  value={parentForm.phone}
                  onChange={(e) => setParentForm({ ...parentForm, phone: e.target.value })}
                  placeholder="+91..."
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Temporary Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={parentForm.password}
                  onChange={(e) => setParentForm({ ...parentForm, password: e.target.value })}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setParentModalOpen(false)} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                {saving ? 'Creating...' : 'Create Parent'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
