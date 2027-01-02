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
import { Bus, Edit2, Plus, Search, Trash2, UserCheck, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import type { BusRecord, DriverRecord } from '../types/models';

export function FleetPage() {
  const { staff } = useAuth();
  const [tab, setTab] = useState<'buses' | 'drivers'>('buses');
  const [search, setSearch] = useState('');
  const [buses, setBuses] = useState<BusRecord[]>([]);
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);

  const [busModalOpen, setBusModalOpen] = useState(false);
  const [editingBus, setEditingBus] = useState<BusRecord | null>(null);
  const [busForm, setBusForm] = useState({
    registrationNumber: '',
    model: '',
    capacity: '40',
    notes: '',
    active: true,
  });

  const [driverModalOpen, setDriverModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<DriverRecord | null>(null);
  const [driverForm, setDriverForm] = useState({
    name: '',
    email: '',
    phone: '',
    licenseNumber: '',
    active: true,
  });

  const [saving, setSaving] = useState(false);
  const [busInitialSnapshot, setBusInitialSnapshot] = useState('');
  const [unsavedBusPromptOpen, setUnsavedBusPromptOpen] = useState(false);
  const [driverInitialSnapshot, setDriverInitialSnapshot] = useState('');
  const [unsavedDriverPromptOpen, setUnsavedDriverPromptOpen] = useState(false);

  useEffect(() => {
    if (!db || !staff) return;
    const unsubBuses = onSnapshot(
      query(collection(db, 'buses'), where('schoolId', '==', staff.schoolId)),
      (snap) => {
        setBuses(
          snap.docs.map((d) => ({ busId: d.id, ...(d.data() as Omit<BusRecord, 'busId'>) })),
        );
      },
    );
    const unsubDrivers = onSnapshot(
      query(collection(db, 'drivers'), where('schoolId', '==', staff.schoolId)),
      (snap) => {
        setDrivers(
          snap.docs.map((d) => ({
            driverId: d.id,
            ...(d.data() as Omit<DriverRecord, 'driverId'>),
          })),
        );
      },
    );
    return () => {
      unsubBuses();
      unsubDrivers();
    };
  }, [staff]);

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return buses;
    return buses.filter(
      (b) =>
        b.registrationNumber?.toLowerCase().includes(q) ||
        b.model?.toLowerCase().includes(q),
    );
  }, [buses, search]);

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter(
      (d) =>
        d.name?.toLowerCase().includes(q) ||
        d.email?.toLowerCase().includes(q) ||
        d.phone?.toLowerCase().includes(q) ||
        d.licenseNumber?.toLowerCase().includes(q),
    );
  }, [drivers, search]);

  const openAddBus = () => {
    const initial = { registrationNumber: '', model: '', capacity: '40', notes: '', active: true };
    setEditingBus(null);
    setBusForm(initial);
    setBusInitialSnapshot(JSON.stringify(initial));
    setUnsavedBusPromptOpen(false);
    setBusModalOpen(true);
  };

  const openEditBus = (bus: BusRecord) => {
    const initial = {
      registrationNumber: bus.registrationNumber || '',
      model: bus.model || '',
      capacity: String(bus.capacity ?? 40),
      notes: bus.notes || '',
      active: bus.active !== false,
    };
    setEditingBus(bus);
    setBusForm(initial);
    setBusInitialSnapshot(JSON.stringify(initial));
    setUnsavedBusPromptOpen(false);
    setBusModalOpen(true);
  };

  const hasUnsavedBusChanges =
    busModalOpen && busInitialSnapshot !== '' && JSON.stringify(busForm) !== busInitialSnapshot;

  const requestCloseBusModal = () => {
    if (hasUnsavedBusChanges) {
      setUnsavedBusPromptOpen(true);
      return;
    }
    setBusModalOpen(false);
  };

  const saveBusChanges = async () => {
    if (!db || !staff || !busForm.registrationNumber.trim()) return;
    setSaving(true);
    try {
      const payload = {
        schoolId: staff.schoolId,
        registrationNumber: busForm.registrationNumber.trim().toUpperCase(),
        model: busForm.model.trim(),
        capacity: Number(busForm.capacity) || 40,
        notes: busForm.notes.trim(),
        active: busForm.active,
        updatedAt: serverTimestamp(),
      };
      if (editingBus) {
        await updateDoc(doc(db, 'buses', editingBus.busId), payload);
        if (editingBus.registrationNumber !== payload.registrationNumber) {
          await apiRequest('/operations/sync/bus', {
            method: 'POST',
            body: JSON.stringify({
              busId: editingBus.busId,
              busNumber: payload.registrationNumber,
            }),
          }).catch(() => undefined);
        }
      } else {
        await addDoc(collection(db, 'buses'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      setUnsavedBusPromptOpen(false);
      setBusModalOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to save bus.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBus = async (e: FormEvent) => {
    e.preventDefault();
    await saveBusChanges();
  };

  const handleToggleBus = async (bus: BusRecord) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'buses', bus.busId), {
        active: !bus.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to update bus status.');
    }
  };

  const handleDeleteBus = async (bus: BusRecord) => {
    if (!db || !window.confirm(`Delete bus ${bus.registrationNumber}?`)) return;
    try {
      await deleteDoc(doc(db, 'buses', bus.busId));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete bus.');
    }
  };

  const openAddDriver = () => {
    const initial = { name: '', email: '', phone: '', licenseNumber: '', active: true };
    setEditingDriver(null);
    setDriverForm(initial);
    setDriverInitialSnapshot(JSON.stringify(initial));
    setUnsavedDriverPromptOpen(false);
    setDriverModalOpen(true);
  };

  const openEditDriver = (driver: DriverRecord) => {
    const initial = {
      name: driver.name || '',
      email: driver.email || '',
      phone: driver.phone || '',
      licenseNumber: driver.licenseNumber || '',
      active: driver.active !== false,
    };
    setEditingDriver(driver);
    setDriverForm(initial);
    setDriverInitialSnapshot(JSON.stringify(initial));
    setUnsavedDriverPromptOpen(false);
    setDriverModalOpen(true);
  };

  const hasUnsavedDriverChanges =
    driverModalOpen &&
    driverInitialSnapshot !== '' &&
    JSON.stringify(driverForm) !== driverInitialSnapshot;

  const requestCloseDriverModal = () => {
    if (hasUnsavedDriverChanges) {
      setUnsavedDriverPromptOpen(true);
      return;
    }
    setDriverModalOpen(false);
  };

  const handleSaveDriver = async (e: FormEvent) => {
    e.preventDefault();
    if (!db || !staff || !driverForm.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        schoolId: staff.schoolId,
        name: driverForm.name.trim(),
        email: driverForm.email.trim().toLowerCase(),
        phone: driverForm.phone.trim(),
        licenseNumber: driverForm.licenseNumber.trim().toUpperCase(),
        active: driverForm.active,
        updatedAt: serverTimestamp(),
      };
      if (editingDriver) {
        await updateDoc(doc(db, 'drivers', editingDriver.driverId), payload);
        if (editingDriver.name !== payload.name) {
          await apiRequest('/operations/sync/driver', {
            method: 'POST',
            body: JSON.stringify({
              driverId: editingDriver.driverId,
              driverName: payload.name,
            }),
          }).catch(() => undefined);
        }
      } else {
        await addDoc(collection(db, 'drivers'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      setDriverModalOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to save driver.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDriver = async (driver: DriverRecord) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'drivers', driver.driverId), {
        active: !driver.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to update driver status.');
    }
  };

  const handleDeleteDriver = async (driver: DriverRecord) => {
    if (!db || !window.confirm(`Delete driver ${driver.name}?`)) return;
    try {
      await deleteDoc(doc(db, 'drivers', driver.driverId));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to delete driver.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Tabs & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap p-1 rounded-control bg-surface border border-surface-outline w-full sm:w-fit self-start">
          <button
            type="button"
            onClick={() => setTab('buses')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === 'buses' ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Bus className="h-4 w-4" />
            Buses ({buses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('drivers')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === 'drivers' ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <UserCheck className="h-4 w-4" />
            Drivers ({drivers.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${tab}...`}
              className="w-full pl-9 pr-3 py-2 rounded-control border border-surface-outline bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <button
            type="button"
            onClick={tab === 'buses' ? openAddBus : openAddDriver}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-sm font-semibold shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add {tab === 'buses' ? 'Bus' : 'Driver'}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bustrack-card overflow-hidden border-slate-300/90 bg-gradient-to-br from-blue-50/50 via-white to-slate-50/50">
        <div className="overflow-x-auto">
          {tab === 'buses' ? (
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-bg border-b border-surface-outline text-xs uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Registration</th>
                  <th className="px-4 py-3 font-semibold">Model</th>
                  <th className="px-4 py-3 font-semibold">Capacity</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-outline">
                {filteredBuses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-ink-secondary">
                      No buses found. Add your first bus to get started.
                    </td>
                  </tr>
                ) : (
                  filteredBuses.map((bus) => (
                    <tr key={bus.busId} className="hover:bg-surface-bg/60">
                      <td className="px-4 py-3 font-mono font-semibold text-ink-primary">
                        {bus.registrationNumber}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">{bus.model || '—'}</td>
                      <td className="px-4 py-3 tabular-nums text-ink-secondary">
                        {bus.capacity ?? '—'} seats
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleBus(bus)}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            bus.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-ink-muted'
                          }`}
                        >
                          {bus.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1">
                        <button
                          type="button"
                          onClick={() => openEditBus(bus)}
                          className="p-1.5 rounded-lg text-ink-secondary hover:bg-primary-container hover:text-primary"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBus(bus)}
                          className="p-1.5 rounded-lg text-ink-secondary hover:bg-red-50 hover:text-status-error"
                        >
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
                  <th className="px-4 py-3 font-semibold">License</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-outline">
                {filteredDrivers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-ink-secondary">
                      No drivers found. Add your first driver to get started.
                    </td>
                  </tr>
                ) : (
                  filteredDrivers.map((driver) => (
                    <tr key={driver.driverId} className="hover:bg-surface-bg/60">
                      <td className="px-4 py-3 font-medium text-ink-primary">{driver.name}</td>
                      <td className="px-4 py-3 text-ink-secondary">{driver.email || '—'}</td>
                      <td className="px-4 py-3 tabular-nums text-ink-secondary">
                        {driver.phone || '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ink-secondary">
                        {driver.licenseNumber || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleDriver(driver)}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            driver.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-ink-muted'
                          }`}
                        >
                          {driver.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1">
                        <button
                          type="button"
                          onClick={() => openEditDriver(driver)}
                          className="p-1.5 rounded-lg text-ink-secondary hover:bg-primary-container hover:text-primary"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteDriver(driver)}
                          className="p-1.5 rounded-lg text-ink-secondary hover:bg-red-50 hover:text-status-error"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Bus Modal */}
      {busModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) requestCloseBusModal();
          }}
        >
          <form onSubmit={handleSaveBus} className="bustrack-card w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingBus ? 'Edit Bus' : 'Add New Bus'}
              </h3>
              <button type="button" onClick={requestCloseBusModal} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Registration Number *</label>
              <input
                required
                value={busForm.registrationNumber}
                onChange={(e) => setBusForm({ ...busForm, registrationNumber: e.target.value })}
                placeholder="MH-12-AB-1234"
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm font-mono uppercase"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Model</label>
                <input
                  value={busForm.model}
                  onChange={(e) => setBusForm({ ...busForm, model: e.target.value })}
                  placeholder="Tata Starbus"
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Capacity</label>
                <input
                  type="number"
                  min={1}
                  value={busForm.capacity}
                  onChange={(e) => setBusForm({ ...busForm, capacity: e.target.value })}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Notes</label>
              <input
                value={busForm.notes}
                onChange={(e) => setBusForm({ ...busForm, notes: e.target.value })}
                placeholder="Optional maintenance or route notes"
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={busForm.active}
                onChange={(e) => setBusForm({ ...busForm, active: e.target.checked })}
              />
              Active in fleet
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={requestCloseBusModal} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Bus'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Driver Modal */}
      {driverModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-primary/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) requestCloseDriverModal();
          }}
        >
          <form onSubmit={handleSaveDriver} className="bustrack-card w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">
                {editingDriver ? 'Edit Driver' : 'Add New Driver'}
              </h3>
              <button type="button" onClick={requestCloseDriverModal} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Full Name *</label>
              <input
                required
                value={driverForm.name}
                onChange={(e) => setDriverForm({ ...driverForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input
                type="email"
                required
                value={driverForm.email}
                onChange={(e) => setDriverForm({ ...driverForm, email: e.target.value })}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Phone</label>
                <input
                  value={driverForm.phone}
                  onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">License No.</label>
                <input
                  value={driverForm.licenseNumber}
                  onChange={(e) => setDriverForm({ ...driverForm, licenseNumber: e.target.value })}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm font-mono uppercase"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={driverForm.active}
                onChange={(e) => setDriverForm({ ...driverForm, active: e.target.checked })}
              />
              Active driver
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={requestCloseDriverModal} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Driver'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unsaved Bus Changes Warning Modal */}
      {unsavedBusPromptOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-ink-primary">
                  Unsaved Bus Changes
                </h3>
                <p className="text-xs text-ink-secondary mt-1">
                  You entered bus details without saving. Would you like to save before closing?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnsavedBusPromptOpen(false)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setUnsavedBusPromptOpen(false)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnsavedBusPromptOpen(false);
                  setBusModalOpen(false);
                }}
                className="px-3.5 py-2 rounded-control border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error"
              >
                Close Without Saving
              </button>
              <button
                type="button"
                disabled={saving || !busForm.registrationNumber.trim()}
                onClick={() => void saveBusChanges()}
                className="px-3.5 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Bus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Driver Changes Warning Modal */}
      {unsavedDriverPromptOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-ink-primary">
                  Unsaved Driver Changes
                </h3>
                <p className="text-xs text-ink-secondary mt-1">
                  You entered driver details without saving. Are you sure you want to close?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnsavedDriverPromptOpen(false)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setUnsavedDriverPromptOpen(false)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnsavedDriverPromptOpen(false);
                  setDriverModalOpen(false);
                }}
                className="px-3.5 py-2 rounded-control border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error"
              >
                Close Without Saving
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
