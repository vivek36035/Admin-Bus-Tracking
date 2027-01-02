import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Edit2,
  History,
  IndianRupee,
  Printer,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import type {
  FeePaymentEntry,
  FeePaymentMethod,
  FeeStatus,
  RouteRecord,
  StudentFeeRecord,
  StudentRecord,
  UserRecord,
} from '../types/models';
import { downloadCsv } from '../utils/csv';
import { computeStopDistances, distanceKm, formatKm } from '../utils/routing';

function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${safe.toLocaleString('en-IN')}`;
}

function computeStatus(totalFee: number, paidAmount: number): FeeStatus {
  if (totalFee > 0 && paidAmount >= totalFee) return 'paid';
  if (paidAmount > 0) return 'partial';
  return 'unpaid';
}

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function downloadFeeReceiptPdf(
  schoolName: string,
  target: MergedStudentFee,
  payment: FeePaymentEntry,
): void {
  const win = window.open('', '_blank', 'width=850,height=700');
  if (!win) {
    window.alert('Please allow popups to download/print the payment receipt.');
    return;
  }
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const receiptNo = payment.id.replace(/^pay_/, 'BT-');
  const statusLabel = target.remainingAmount <= 0 ? 'PAID IN FULL' : 'PARTIAL PAYMENT';
  const statusColor = target.remainingAmount <= 0 ? '#059669' : '#D97706';

  win.document.write(`<!doctype html>
<html>
<head>
  <title>Receipt ${esc(receiptNo)} — ${esc(target.student.name)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    body { font-family: Inter, Arial, sans-serif; color: #0F172A; background: #fff; margin: 0; }
    .box { border: 2px solid #1E3A8A; border-radius: 12px; padding: 28px; max-width: 680px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #E2E8F0; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-size: 22px; font-weight: 800; color: #1E3A8A; margin: 0; }
    .sub { font-size: 12px; color: #64748B; margin-top: 4px; }
    .badge { display: inline-block; padding: 5px 12px; border-radius: 9999px; font-size: 11px; font-weight: 700; color: #fff; background: ${statusColor}; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 24px; margin-bottom: 20px; font-size: 13px; }
    .label { color: #64748B; font-size: 11px; text-transform: uppercase; font-weight: 600; margin-bottom: 2px; }
    .val { color: #0F172A; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
    th, td { border: 1px solid #CBD5E1; padding: 10px 12px; text-align: left; }
    th { background: #EFF0FF; color: #1E3A8A; font-weight: 700; }
    .right { text-align: right; font-variant-numeric: tabular-nums; }
    .highlight td { background: #ECFDF5; color: #065F46; font-weight: 800; font-size: 15px; }
    .footer { margin-top: 32px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 11px; color: #64748B; }
    .sig { border-top: 1px solid #475569; padding-top: 6px; width: 180px; text-align: center; color: #0F172A; font-weight: 600; }
  </style>
</head>
<body>
  <div class="box">
    <div class="header">
      <div>
        <h1 class="brand">${esc(schoolName || 'BusTrack School Transport')}</h1>
        <p class="sub">Official School Bus Fee Payment Receipt</p>
      </div>
      <div style="text-align:right;">
        <span class="badge">${statusLabel}</span>
        <p class="sub" style="margin-top:8px;">Receipt #: <strong>${esc(receiptNo)}</strong></p>
        <p class="sub">Date: <strong>${esc(payment.date)}</strong></p>
      </div>
    </div>

    <div class="grid">
      <div>
        <div class="label">Student Name</div>
        <div class="val">${esc(target.student.name)}</div>
      </div>
      <div>
        <div class="label">Parent / Guardian</div>
        <div class="val">${esc(target.guardianNames)}</div>
      </div>
      <div>
        <div class="label">Grade / Section</div>
        <div class="val">${esc([target.student.grade, target.student.section].filter(Boolean).join(' - ') || '—')}</div>
      </div>
      <div>
        <div class="label">Bus Route</div>
        <div class="val">${esc(target.routeName)}${target.twoWayKm > 0 ? ` (${formatKm(target.twoWayKm)} 2-way)` : ''}</div>
      </div>
      <div>
        <div class="label">Payment Mode</div>
        <div class="val">${payment.method === 'cash' ? 'Cash' : 'Online (UPI / Bank / Card)'}</div>
      </div>
      <div>
        <div class="label">Transaction ID</div>
        <div class="val" style="font-family:monospace;">${esc(payment.transactionId || 'N/A (Cash)')}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th class="right">Amount (INR)</th>
        </tr>
      </thead>
      <tbody>
        <tr class="highlight">
          <td>Bus Fee Payment Received (${esc(payment.date)})</td>
          <td class="right">${esc(formatInr(payment.amount))}</td>
        </tr>
        <tr>
          <td>Total Annual Bus Fee</td>
          <td class="right">${esc(formatInr(target.totalFee))}</td>
        </tr>
        <tr>
          <td>Total Paid to Date</td>
          <td class="right">${esc(formatInr(target.paidAmount))}</td>
        </tr>
        <tr>
          <td><strong>Remaining Balance</strong></td>
          <td class="right"><strong>${esc(formatInr(target.remainingAmount))}</strong></td>
        </tr>
      </tbody>
    </table>

    ${payment.note ? `<p style="font-size:12px;color:#475569;"><strong>Note:</strong> ${esc(payment.note)}</p>` : ''}

    <div class="footer">
      <div>
        Recorded by: ${esc(payment.recordedBy || 'Admin')}<br/>
        Generated on: ${new Date().toLocaleString()}
      </div>
      <div class="sig">Authorized Signature</div>
    </div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

const DEFAULT_MONTHS = 10;

// Tiered annual rate per 2-way km (near routes have slightly higher per-km rate;
// 60 km one-way = 120 km two-way × ₹250 = ₹30,000 / year).
function getTieredAnnualRatePerTwoWayKm(twoWayKm: number): number {
  if (twoWayKm <= 10) return 600;
  if (twoWayKm <= 25) return 450;
  if (twoWayKm <= 50) return 350;
  if (twoWayKm <= 80) return 300;
  return 250;
}

function computeAutoTwoWayFee(
  student: StudentRecord,
  route: RouteRecord | undefined,
  customAnnualRate?: number,
  months = DEFAULT_MONTHS,
): {
  oneWayKm: number;
  twoWayKm: number;
  annualRatePerKm: number;
  monthlyFee: number;
  totalFee: number;
} {
  const stops = route?.stops ? [...route.stops].sort((a, b) => a.order - b.order) : [];
  let oneWayKm = 0;
  if (stops.length >= 2) {
    const idx = stops.findIndex((s) => s.stopId === student.defaultStopId);
    if (idx >= 0) {
      for (let i = idx; i < stops.length - 1; i += 1) {
        oneWayKm += distanceKm(stops[i].lat, stops[i].lng, stops[i + 1].lat, stops[i + 1].lng);
      }
      if (oneWayKm < 0.2) {
        oneWayKm = computeStopDistances(stops).totalKm;
      }
    } else {
      oneWayKm = computeStopDistances(stops).totalKm;
    }
  }
  const twoWayKm = oneWayKm * 2;
  const annualRatePerKm =
    typeof customAnnualRate === 'number' && customAnnualRate > 0
      ? customAnnualRate
      : getTieredAnnualRatePerTwoWayKm(twoWayKm);
  const rawAnnual = twoWayKm > 0 ? Math.max(3000, Math.round((twoWayKm * annualRatePerKm) / 100) * 100) : 0;
  const totalFee = Math.round(((rawAnnual * months) / DEFAULT_MONTHS) / 50) * 50;
  const monthlyFee = months > 0 ? Math.round(totalFee / months) : 0;
  return { oneWayKm, twoWayKm, annualRatePerKm, monthlyFee, totalFee };
}

interface MergedStudentFee {
  student: StudentRecord;
  routeName: string;
  guardianNames: string;
  totalFee: number;
  isAutoFee: boolean;
  oneWayKm: number;
  twoWayKm: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  status: FeeStatus;
  payments: FeePaymentEntry[];
}

export function FeesPage() {
  const { staff } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | FeeStatus>('all');

  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [parents, setParents] = useState<UserRecord[]>([]);
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [schoolName, setSchoolName] = useState('BusTrack School Transport');
  const [feesMap, setFeesMap] = useState<Map<string, StudentFeeRecord>>(new Map());

  // Set Fee Modal
  const [feeTarget, setFeeTarget] = useState<MergedStudentFee | null>(null);
  const [feeAmount, setFeeAmount] = useState('');
  const [feeDueDate, setFeeDueDate] = useState('');
  const [feeInitialSnapshot, setFeeInitialSnapshot] = useState('');
  const [unsavedFeePromptOpen, setUnsavedFeePromptOpen] = useState(false);
  const [ratePerTwoWayKm, setRatePerTwoWayKm] = useState(''); // blank = auto tiered slab rate
  const [feeMonths, setFeeMonths] = useState('10');
  const [saving, setSaving] = useState(false);

  // Record Payment Modal
  const [payTarget, setPayTarget] = useState<MergedStudentFee | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayYmd());
  const [payMethod, setPayMethod] = useState<FeePaymentMethod>('upi');
  const [payTransactionId, setPayTransactionId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payInitialSnapshot, setPayInitialSnapshot] = useState('');
  const [unsavedPayPromptOpen, setUnsavedPayPromptOpen] = useState(false);

  // History Modal
  const [historyTarget, setHistoryTarget] = useState<MergedStudentFee | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editPayDraft, setEditPayDraft] = useState({
    amount: '',
    date: todayYmd(),
    method: 'cash' as FeePaymentMethod,
    transactionId: '',
    note: '',
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [kpiModal, setKpiModal] = useState<'total' | 'paid' | 'remaining' | 'pending' | null>(null);

  useEffect(() => {
    if (!db || !staff) return;
    const s = staff.schoolId;

    const u1 = onSnapshot(
      query(collection(db, 'students'), where('schoolId', '==', s)),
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
    const u2 = onSnapshot(
      query(collection(db, 'users'), where('schoolId', '==', s), where('role', '==', 'parent')),
      (snap) => {
        setParents(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserRecord, 'uid'>) })));
      },
    );
    const u3 = onSnapshot(
      query(collection(db, 'routes'), where('schoolId', '==', s)),
      (snap) => {
        setRoutes(snap.docs.map((d) => ({ routeId: d.id, ...(d.data() as Omit<RouteRecord, 'routeId'>) })));
      },
    );
    const u4 = onSnapshot(
      query(collection(db, 'studentFees'), where('schoolId', '==', s)),
      (snap) => {
        const next = new Map<string, StudentFeeRecord>();
        snap.docs.forEach((d) => {
          const data = d.data() as Partial<StudentFeeRecord>;
          next.set(d.id, {
            studentId: d.id,
            schoolId: s,
            totalFee: Number(data.totalFee) || 0,
            paidAmount: Number(data.paidAmount) || 0,
            remainingAmount: Number(data.remainingAmount) || 0,
            dueDate: data.dueDate || '',
            status: (data.status as FeeStatus) || 'unpaid',
            payments: Array.isArray(data.payments) ? data.payments : [],
          });
        });
        setFeesMap(next);
      },
      (err) => {
        console.error('[FeesPage studentFees listener]', err);
        setActionError(
          `Firestore permission error on "studentFees": ${err.message}. Add the studentFees rule in Firebase Console → Firestore → Rules and click Publish.`,
        );
      },
    );

    const u5 = onSnapshot(doc(db, 'schools', s), (snap) => {
      const name = snap.exists() ? snap.data()?.name : '';
      if (typeof name === 'string' && name.trim()) {
        setSchoolName(name.trim());
      }
    });

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [staff]);

  const routeObjMap = useMemo(() => new Map(routes.map((r) => [r.routeId, r])), [routes]);
  const routeMap = useMemo(() => new Map(routes.map((r) => [r.routeId, r.name])), [routes]);
  const parentMap = useMemo(() => new Map(parents.map((p) => [p.uid, p])), [parents]);

  const mergedFees = useMemo((): MergedStudentFee[] => {
    return students
      .map((student) => {
        const rec = feesMap.get(student.studentId);
        const route = student.defaultRouteId ? routeObjMap.get(student.defaultRouteId) : undefined;
        const auto = computeAutoTwoWayFee(student, route);
        const hasCustomFee = Boolean(rec && rec.totalFee > 0);
        const totalFee = hasCustomFee ? rec!.totalFee : auto.totalFee;
        const payments = rec?.payments ?? [];
        const paymentsSum = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        const paidAmount = payments.length > 0 ? paymentsSum : Number(rec?.paidAmount) || 0;
        const remainingAmount = Math.max(0, totalFee - paidAmount);
        const status = computeStatus(totalFee, paidAmount);
        const routeName = student.defaultRouteId
          ? routeMap.get(student.defaultRouteId) || 'Unassigned'
          : 'Unassigned';
        const guardianNames =
          student.guardianIds.length > 0
            ? student.guardianIds.map((id) => parentMap.get(id)?.displayName || id).join(', ')
            : 'No Parent Linked';
        return {
          student,
          routeName,
          guardianNames,
          totalFee,
          isAutoFee: !hasCustomFee && auto.totalFee > 0,
          oneWayKm: auto.oneWayKm,
          twoWayKm: auto.twoWayKm,
          paidAmount,
          remainingAmount,
          dueDate: rec?.dueDate || '',
          status,
          payments,
        };
      })
      .sort((a, b) => a.student.name.localeCompare(b.student.name));
  }, [students, feesMap, routeMap, routeObjMap, parentMap]);

  const filteredFees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedFees.filter((f) => {
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.student.name.toLowerCase().includes(q) ||
        f.guardianNames.toLowerCase().includes(q) ||
        f.routeName.toLowerCase().includes(q)
      );
    });
  }, [mergedFees, search, statusFilter]);

  const totals = useMemo(() => {
    let totalExpected = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let pendingCount = 0;
    mergedFees.forEach((f) => {
      totalExpected += f.totalFee;
      totalPaid += f.paidAmount;
      totalRemaining += f.remainingAmount;
      if (f.remainingAmount > 0 || (f.totalFee === 0 && f.student.active)) {
        if (f.remainingAmount > 0) pendingCount += 1;
      }
    });
    return { totalExpected, totalPaid, totalRemaining, pendingCount };
  }, [mergedFees]);

  // Group by Parent (so 1 parent with 2 students clearly shows both separate fees + combined total)
  const parentGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        parentId: string;
        parentName: string;
        parentEmail: string;
        children: MergedStudentFee[];
        totalFee: number;
        paidAmount: number;
        remainingAmount: number;
      }
    >();

    filteredFees.forEach((f) => {
      const gIds = f.student.guardianIds.length > 0 ? f.student.guardianIds : ['unlinked'];
      gIds.forEach((gid) => {
        const parent = parentMap.get(gid);
        const existing = map.get(gid) || {
          parentId: gid,
          parentName: parent?.displayName || (gid === 'unlinked' ? 'Unlinked Students' : gid),
          parentEmail: parent?.email || '',
          children: [],
          totalFee: 0,
          paidAmount: 0,
          remainingAmount: 0,
        };
        existing.children.push(f);
        existing.totalFee += f.totalFee;
        existing.paidAmount += f.paidAmount;
        existing.remainingAmount += f.remainingAmount;
        map.set(gid, existing);
      });
    });

    return Array.from(map.values()).sort((a, b) => a.parentName.localeCompare(b.parentName));
  }, [filteredFees, parentMap]);

  const persistFeeRecord = async (
    studentId: string,
    totalFee: number,
    dueDate: string,
    payments: FeePaymentEntry[],
  ) => {
    if (!db || !staff) return;
    const paidAmount = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const remainingAmount = Math.max(0, totalFee - paidAmount);
    const status = computeStatus(totalFee, paidAmount);

    await setDoc(
      doc(db, 'studentFees', studentId),
      {
        studentId,
        schoolId: staff.schoolId,
        totalFee,
        paidAmount,
        remainingAmount,
        dueDate,
        status,
        payments,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  };

  const saveFeeChanges = async () => {
    if (!feeTarget) return;
    const numeric = Math.max(0, Number(feeAmount) || 0);
    setSaving(true);
    setActionError(null);
    try {
      await persistFeeRecord(
        feeTarget.student.studentId,
        numeric,
        feeDueDate,
        feeTarget.payments,
      );
      setUnsavedFeePromptOpen(false);
      setFeeTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save bus fee.';
      setActionError(
        msg.toLowerCase().includes('permission')
          ? `Permission denied: Add the "studentFees" rule in Firebase Console → Firestore → Rules and click Publish.`
          : msg,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFee = async (e: FormEvent) => {
    e.preventDefault();
    await saveFeeChanges();
  };

  const hasUnsavedFeeChanges =
    Boolean(feeTarget) &&
    feeInitialSnapshot !== '' &&
    JSON.stringify({ feeAmount, feeDueDate }) !== feeInitialSnapshot;

  const requestCloseFeeModal = () => {
    if (hasUnsavedFeeChanges) {
      setUnsavedFeePromptOpen(true);
      return;
    }
    setFeeTarget(null);
  };

  const savePaymentEntry = async () => {
    if (!payTarget || !staff) return;
    const numeric = Number(payAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setActionError('Please enter a valid payment amount.');
      setUnsavedPayPromptOpen(false);
      return;
    }
    if (numeric > payTarget.remainingAmount) {
      setActionError(
        `Payment cannot exceed the remaining fee of ${formatInr(payTarget.remainingAmount)}.`,
      );
      setUnsavedPayPromptOpen(false);
      return;
    }
    if (payMethod !== 'cash' && !payTransactionId.trim()) {
      setActionError('Transaction ID is required for Online payments.');
      setUnsavedPayPromptOpen(false);
      return;
    }

    const newPayment: FeePaymentEntry = {
      id: `pay_${Date.now()}`,
      amount: numeric,
      date: payDate || todayYmd(),
      method: payMethod,
      transactionId: payMethod !== 'cash' ? payTransactionId.trim() : '',
      note: payNote.trim(),
      recordedBy: staff.displayName || staff.email,
      recordedAt: new Date().toISOString(),
    };

    setSaving(true);
    setActionError(null);
    try {
      await persistFeeRecord(
        payTarget.student.studentId,
        payTarget.totalFee,
        payTarget.dueDate,
        [newPayment, ...payTarget.payments],
      );
      setUnsavedPayPromptOpen(false);
      setPayTarget(null);
      setPayAmount('');
      setPayTransactionId('');
      setPayNote('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save payment.';
      setActionError(
        msg.toLowerCase().includes('permission')
          ? `Permission denied: Add the "studentFees" rule in Firebase Console → Firestore → Rules and click Publish.`
          : msg,
      );
      setUnsavedPayPromptOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    await savePaymentEntry();
  };

  const handleSaveEditedPayment = async (target: MergedStudentFee, paymentId: string) => {
    const numeric = Number(editPayDraft.amount);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    const otherPaid = target.payments
      .filter((p) => p.id !== paymentId)
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const maxAllowed = Math.max(0, target.totalFee - otherPaid);
    if (numeric > maxAllowed) {
      setActionError(
        `Amount cannot exceed ${formatInr(maxAllowed)} (total fee ${formatInr(target.totalFee)} minus other payments ${formatInr(otherPaid)}).`,
      );
      return;
    }
    if (editPayDraft.method !== 'cash' && !editPayDraft.transactionId.trim()) {
      setActionError('Transaction ID is required for Online payments.');
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const nextPayments = target.payments.map((p) =>
        p.id === paymentId
          ? {
              ...p,
              amount: numeric,
              date: editPayDraft.date || p.date,
              method: editPayDraft.method,
              transactionId: editPayDraft.method !== 'cash' ? editPayDraft.transactionId.trim() : '',
              note: editPayDraft.note.trim(),
            }
          : p,
      );
      await persistFeeRecord(target.student.studentId, target.totalFee, target.dueDate, nextPayments);
      const paid = nextPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      setHistoryTarget({
        ...target,
        payments: nextPayments,
        paidAmount: paid,
        remainingAmount: Math.max(0, target.totalFee - paid),
        status: computeStatus(target.totalFee, paid),
      });
      setEditingPaymentId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePayment = async (target: MergedStudentFee, paymentId: string) => {
    if (!window.confirm('Remove this payment entry?')) return;
    setActionError(null);
    try {
      const nextPayments = target.payments.filter((p) => p.id !== paymentId);
      await persistFeeRecord(target.student.studentId, target.totalFee, target.dueDate, nextPayments);
      if (historyTarget && historyTarget.student.studentId === target.student.studentId) {
        const paid = nextPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        setHistoryTarget({
          ...historyTarget,
          payments: nextPayments,
          paidAmount: paid,
          remainingAmount: Math.max(0, target.totalFee - paid),
          status: computeStatus(target.totalFee, paid),
        });
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove payment entry.');
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `bustrack-fees-${todayYmd()}.csv`,
      ['Student', 'Grade', 'Route', 'Parent / Guardian', 'Total Fee (INR)', 'Paid (INR)', 'Remaining (INR)', 'Due Date', 'Status'],
      filteredFees.map((f) => [
        f.student.name,
        [f.student.grade, f.student.section].filter(Boolean).join(' - '),
        f.routeName,
        f.guardianNames,
        f.totalFee,
        f.paidAmount,
        f.remainingAmount,
        f.dueDate,
        f.status,
      ]),
    );
  };

  const statusBadge = (status: FeeStatus) => {
    if (status === 'paid') return 'bg-emerald-100 text-emerald-800';
    if (status === 'partial') return 'bg-amber-100 text-amber-800';
    return 'bg-rose-100 text-rose-700';
  };

  const openSetFee = (f: MergedStudentFee) => {
    const initialAmt = String(f.totalFee || '');
    const initialDue = f.dueDate || '';
    setActionError(null);
    setFeeTarget(f);
    setFeeAmount(initialAmt);
    setFeeDueDate(initialDue);
    setRatePerTwoWayKm('');
    setFeeInitialSnapshot(JSON.stringify({ feeAmount: initialAmt, feeDueDate: initialDue }));
    setUnsavedFeePromptOpen(false);
  };

  const openPayModal = (f: MergedStudentFee) => {
    const initialAmt = f.remainingAmount > 0 ? String(f.remainingAmount) : '';
    const initialDate = todayYmd();
    setActionError(null);
    setPayTarget(f);
    setPayAmount(initialAmt);
    setPayDate(initialDate);
    setPayMethod('upi');
    setPayTransactionId('');
    setPayNote('');
    setPayInitialSnapshot(
      JSON.stringify({
        payAmount: initialAmt,
        payDate: initialDate,
        payMethod: 'upi',
        payTransactionId: '',
        payNote: '',
      }),
    );
    setUnsavedPayPromptOpen(false);
  };

  const hasUnsavedPayChanges =
    Boolean(payTarget) &&
    payInitialSnapshot !== '' &&
    JSON.stringify({ payAmount, payDate, payMethod, payTransactionId, payNote }) !==
      payInitialSnapshot;

  const requestClosePayModal = () => {
    if (hasUnsavedPayChanges) {
      setUnsavedPayPromptOpen(true);
      return;
    }
    setPayTarget(null);
  };

  return (
    <div className="space-y-5">
      {actionError && (
        <div className="p-3.5 rounded-control bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}
      {/* 4 Clickable Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setKpiModal('total')}
          className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 stagger-item stagger-1 p-4 text-left border-blue-300/80 bg-gradient-to-br from-blue-100 via-blue-50/80 to-white"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#1E3A8A]">Total Fees</p>
            <IndianRupee className="h-4 w-4 text-[#1E3A8A]" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-[#1E3A8A] tabular-nums">
            {formatInr(totals.totalExpected)}
          </p>
          <p className="mt-1 text-[10px] font-medium text-[#1E3A8A]/70">Click for details</p>
        </button>
        <button
          type="button"
          onClick={() => setKpiModal('paid')}
          className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 stagger-item stagger-2 p-4 text-left border-emerald-300/90 bg-gradient-to-br from-emerald-100 via-emerald-50/80 to-white"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">Total Paid</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-emerald-800 tabular-nums">
            {formatInr(totals.totalPaid)}
          </p>
          <p className="mt-1 text-[10px] font-medium text-emerald-800/70">Click for details</p>
        </button>
        <button
          type="button"
          onClick={() => setKpiModal('remaining')}
          className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 stagger-item stagger-3 p-4 text-left border-rose-300/90 bg-gradient-to-br from-rose-100 via-rose-50/80 to-white"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-rose-800">Remaining Due</p>
            <AlertCircle className="h-4 w-4 text-rose-700" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-rose-700 tabular-nums">
            {formatInr(totals.totalRemaining)}
          </p>
          <p className="mt-1 text-[10px] font-medium text-rose-800/70">Click for details</p>
        </button>
        <button
          type="button"
          onClick={() => setKpiModal('pending')}
          className="bustrack-card-hover hover:scale-[1.03] hover:-translate-y-1 transition-all duration-200 stagger-item stagger-4 p-4 text-left border-amber-300/90 bg-gradient-to-br from-amber-100 via-amber-50/80 to-white"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-amber-900">Students Pending</p>
            <Clock className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-display font-extrabold text-amber-900 tabular-nums">
            {totals.pendingCount}
          </p>
          <p className="mt-1 text-[10px] font-medium text-amber-900/70">Click for details</p>
        </button>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-primary-container text-primary text-xs font-semibold">
            <Users className="h-3.5 w-3.5" />
            {parentGroups.length} Parent(s)
          </span>

          <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
            <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, parent, or route..."
              className="w-full pl-9 pr-3 py-2 rounded-control border border-surface-outline bg-surface text-xs"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | FeeStatus)}
            className="px-3 py-2 rounded-control border border-surface-outline bg-surface text-xs"
          >
            <option value="all">All Status</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-surface-outline bg-surface hover:bg-surface-bg text-xs font-semibold text-ink-primary self-start lg:self-auto"
        >
          <Download className="h-4 w-4" />
          Export Fees CSV
        </button>
      </div>

      {/* Parent-wise Fees Cards (1 parent with 2+ students shows separate fees + combined total) */}
      <div className="space-y-4">
          {parentGroups.length === 0 ? (
            <div className="bustrack-card p-10 text-center text-sm text-ink-secondary">
              No parent records match your filters.
            </div>
          ) : (
            parentGroups.map((group) => (
              <div
                key={group.parentId}
                className={`bustrack-card overflow-hidden border-l-4 ${
                  group.remainingAmount > 0
                    ? 'border-l-rose-500 border-rose-200/80'
                    : 'border-l-emerald-500 border-emerald-200/80'
                }`}
              >
                <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-gradient-to-r from-blue-50/90 to-white border-b border-surface-outline">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display font-bold text-ink-primary">{group.parentName}</h3>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-primary">
                        {group.children.length} student(s)
                      </span>
                    </div>
                    {group.parentEmail && (
                      <p className="text-xs text-ink-muted">{group.parentEmail}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                    <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-[#1E3A8A] font-semibold">
                      Total: {formatInr(group.totalFee)}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-semibold">
                      Paid: {formatInr(group.paidAmount)}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 font-bold">
                      Remaining: {formatInr(group.remainingAmount)}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-surface-outline">
                  {group.children.map((child) => (
                    <div
                      key={child.student.studentId}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white hover:bg-sky-50/70 transition-colors"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-ink-primary">
                            {child.student.name}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${statusBadge(child.status)}`}>
                            {child.status}
                          </span>
                        </div>
                        <p className="text-xs text-ink-muted">
                          {[child.student.grade, child.student.section].filter(Boolean).join(' - ')} · Route: {child.routeName}
                          {child.twoWayKm > 0 ? ` · ${formatKm(child.twoWayKm)} (2-way)` : ''}
                          {child.dueDate ? ` · Due: ${child.dueDate}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        <span className="text-ink-secondary">Fee: <strong>{formatInr(child.totalFee)}</strong></span>
                        <span className="text-emerald-700">Paid: <strong>{formatInr(child.paidAmount)}</strong></span>
                        <span className="text-rose-600">Rem: <strong>{formatInr(child.remainingAmount)}</strong></span>
                        <button
                          type="button"
                          onClick={() => openSetFee(child)}
                          className="px-2 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-primary"
                        >
                          Edit Fee
                        </button>
                        <button
                          type="button"
                          onClick={() => openPayModal(child)}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                        >
                          Paid (Cash / Online)
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(child)}
                          className="p-1 rounded text-ink-secondary hover:bg-primary-container hover:text-primary"
                          title="History"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
      </div>

      {/* Set Fee Modal */}
      {feeTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) requestCloseFeeModal();
          }}
        >
          <form onSubmit={handleSaveFee} className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-display font-bold">Edit Bus Fee — {feeTarget.student.name}</h3>
                <p className="text-xs text-ink-secondary">Route: {feeTarget.routeName} · Parent: {feeTarget.guardianNames}</p>
              </div>
              <button type="button" onClick={requestCloseFeeModal} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Total Bus Fee (₹) *</label>
              <input
                type="number"
                min={0}
                required
                value={feeAmount}
                onChange={(e) => setFeeAmount(e.target.value)}
                placeholder="e.g., 12000"
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
              />
            </div>

            {/* Two-Way Fee Calculator (Coming + Going combined) */}
            {(() => {
              const route = routes.find((r) => r.routeId === feeTarget.student.defaultRouteId);
              const stops = route?.stops ? [...route.stops].sort((a, b) => a.order - b.order) : [];
              let oneWayKm = 0;
              if (stops.length >= 2) {
                const studentStopIdx = stops.findIndex((s) => s.stopId === feeTarget.student.defaultStopId);
                if (studentStopIdx >= 0) {
                  // Sum distance from student's stop to the final stop (school)
                  for (let i = studentStopIdx; i < stops.length - 1; i += 1) {
                    oneWayKm += distanceKm(stops[i].lat, stops[i].lng, stops[i + 1].lat, stops[i + 1].lng);
                  }
                  if (oneWayKm < 0.2) {
                    oneWayKm = computeStopDistances(stops).totalKm;
                  }
                } else {
                  oneWayKm = computeStopDistances(stops).totalKm;
                }
              }
              const twoWayKm = oneWayKm * 2;
              const autoSlabRate = getTieredAnnualRatePerTwoWayKm(twoWayKm);
              const customRate = ratePerTwoWayKm.trim() ? Math.max(0, Number(ratePerTwoWayKm) || 0) : autoSlabRate;
              const months = Math.max(1, Number(feeMonths) || DEFAULT_MONTHS);
              const rawAnnual =
                twoWayKm > 0 ? Math.max(3000, Math.round((twoWayKm * customRate) / 100) * 100) : 0;
              const calculatedTotal = Math.round(((rawAnnual * months) / DEFAULT_MONTHS) / 50) * 50;
              const monthlyFee = months > 0 ? Math.round(calculatedTotal / months) : 0;

              return (
                <div className="p-3.5 rounded-control border border-blue-200 bg-gradient-to-br from-blue-50 to-white space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1E3A8A]">Tiered Two-Way Calculator (AM + PM)</span>
                    <span className="font-mono font-semibold text-primary tabular-nums">
                      {oneWayKm > 0 ? `${formatKm(oneWayKm)} × 2 = ${formatKm(twoWayKm)}` : 'No route km'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-medium text-ink-secondary mb-0.5">
                        Rate / 2-way km / yr (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={ratePerTwoWayKm}
                        placeholder={`Auto: ₹${autoSlabRate}`}
                        onChange={(e) => setRatePerTwoWayKm(e.target.value)}
                        className="w-full px-2 py-1.5 rounded border border-blue-200 bg-white text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-ink-secondary mb-0.5">
                        Period
                      </label>
                      <select
                        value={feeMonths}
                        onChange={(e) => setFeeMonths(e.target.value)}
                        className="w-full px-2 py-1.5 rounded border border-blue-200 bg-white text-xs"
                      >
                        <option value="1">1 Month</option>
                        <option value="6">6 Months</option>
                        <option value="10">Full Year (10 mo)</option>
                        <option value="12">12 Months</option>
                      </select>
                    </div>
                  </div>
                  {oneWayKm > 0 ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-ink-secondary tabular-nums">
                        {formatKm(twoWayKm)} × ₹{customRate} ={' '}
                        <strong className="text-[#1E3A8A]">{formatInr(calculatedTotal)}</strong>{' '}
                        <span className="text-[10px] text-ink-muted">({formatInr(monthlyFee)}/mo)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setFeeAmount(String(calculatedTotal))}
                        className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] font-semibold shrink-0"
                      >
                        Apply Fee
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-ink-muted">
                      Link a route with 2+ stops to this student to auto-calculate two-way km fees.
                    </p>
                  )}
                </div>
              );
            })()}
            <div>
              <label className="block text-xs font-medium mb-1">Due Date (Optional)</label>
              <input
                type="date"
                value={feeDueDate}
                onChange={(e) => setFeeDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-surface-outline">
              <button type="button" onClick={requestCloseFeeModal} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Fee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) requestClosePayModal();
          }}
        >
          <form onSubmit={handleRecordPayment} className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-display font-bold">Record Payment — {payTarget.student.name}</h3>
                <p className="text-xs text-ink-secondary tabular-nums">
                  Total: {formatInr(payTarget.totalFee)} · Paid: {formatInr(payTarget.paidAmount)} · Remaining:{' '}
                  <strong className="text-rose-600">{formatInr(payTarget.remainingAmount)}</strong>
                </p>
              </div>
              <button type="button" onClick={requestClosePayModal} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            {actionError && (
              <div className="p-3 rounded-control bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {actionError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Amount Paid (₹) *</label>
                <input
                  type="number"
                  min={1}
                  max={payTarget.remainingAmount > 0 ? payTarget.remainingAmount : undefined}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Payment Date *</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
                />
              </div>
            </div>
            {Number(payAmount) > payTarget.remainingAmount && (
              <div className="p-2.5 rounded-control bg-red-50 border border-red-200 text-xs text-red-700 font-semibold tabular-nums">
                Cannot exceed remaining fee of {formatInr(payTarget.remainingAmount)}.
              </div>
            )}
            {payTarget.remainingAmount > 0 && (
              <button
                type="button"
                onClick={() => setPayAmount(String(payTarget.remainingAmount))}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Fill full remaining ({formatInr(payTarget.remainingAmount)})
              </button>
            )}
            <div>
              <label className="block text-xs font-medium mb-1.5">Paid By *</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayMethod('cash')}
                  className={`py-2.5 px-3 rounded-control border text-xs font-bold transition-colors ${
                    payMethod === 'cash'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-surface border-surface-outline text-ink-secondary hover:bg-surface-bg'
                  }`}
                >
                  Cash
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethod('upi')}
                  className={`py-2.5 px-3 rounded-control border text-xs font-bold transition-colors ${
                    payMethod !== 'cash'
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-surface border-surface-outline text-ink-secondary hover:bg-surface-bg'
                  }`}
                >
                  Online (UPI / Bank / Card)
                </button>
              </div>
            </div>
            {payMethod !== 'cash' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Transaction ID <span className="text-status-error">*</span>
                </label>
                <input
                  required
                  value={payTransactionId}
                  onChange={(e) => setPayTransactionId(e.target.value)}
                  placeholder="Enter UPI / Bank transaction reference ID"
                  className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm font-mono"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Note / Receipt # (Optional)</label>
              <input
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="e.g., GPay ref or receipt no."
                className="w-full px-3 py-2 rounded-control border border-surface-outline text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-surface-outline">
              <button type="button" onClick={requestClosePayModal} className="px-4 py-2 rounded-control border border-surface-outline text-xs font-semibold">
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  saving ||
                  payTarget.remainingAmount <= 0 ||
                  Number(payAmount) > payTarget.remainingAmount ||
                  Number(payAmount) <= 0 ||
                  (payMethod !== 'cash' && !payTransactionId.trim())
                }
                className="px-4 py-2 rounded-control bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 p-4">
          <div className="bustrack-card w-full max-w-lg p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-display font-bold">
                  Payment History — {historyTarget.student.name}
                </h3>
                <p className="text-xs text-ink-secondary tabular-nums">
                  Total: {formatInr(historyTarget.totalFee)} · Paid: {formatInr(historyTarget.paidAmount)} · Remaining: {formatInr(historyTarget.remainingAmount)}
                </p>
              </div>
              <button type="button" onClick={() => setHistoryTarget(null)} className="p-1 rounded-lg hover:bg-surface-bg">
                <X className="h-4 w-4" />
              </button>
            </div>
            {historyTarget.payments.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-secondary">
                No payments recorded for this student yet.
              </p>
            ) : (
              <ul className="space-y-2 max-h-80 overflow-y-auto">
                {historyTarget.payments.map((p) => {
                  const isEditing = editingPaymentId === p.id;
                  return (
                    <li
                      key={p.id}
                      className="p-3 rounded-control border border-emerald-200 bg-emerald-50/70 text-xs space-y-2"
                    >
                      {isEditing ? (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min={1}
                              value={editPayDraft.amount}
                              onChange={(e) => setEditPayDraft({ ...editPayDraft, amount: e.target.value })}
                              placeholder="Amount (₹)"
                              className="px-2.5 py-1.5 rounded border border-emerald-300 bg-white text-xs tabular-nums"
                            />
                            <input
                              type="date"
                              value={editPayDraft.date}
                              onChange={(e) => setEditPayDraft({ ...editPayDraft, date: e.target.value })}
                              className="px-2.5 py-1.5 rounded border border-emerald-300 bg-white text-xs"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="grid grid-cols-2 gap-1">
                              <button
                                type="button"
                                onClick={() => setEditPayDraft({ ...editPayDraft, method: 'cash' })}
                                className={`py-1 rounded text-[11px] font-bold border ${
                                  editPayDraft.method === 'cash'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white border-emerald-200 text-ink-secondary'
                                }`}
                              >
                                Cash
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditPayDraft({ ...editPayDraft, method: 'upi' })}
                                className={`py-1 rounded text-[11px] font-bold border ${
                                  editPayDraft.method !== 'cash'
                                    ? 'bg-primary text-white border-primary'
                                    : 'bg-white border-emerald-200 text-ink-secondary'
                                }`}
                              >
                                Online
                              </button>
                            </div>
                            <input
                              value={editPayDraft.note}
                              onChange={(e) => setEditPayDraft({ ...editPayDraft, note: e.target.value })}
                              placeholder="Note (optional)"
                              className="px-2.5 py-1 rounded border border-emerald-300 bg-white text-xs"
                            />
                          </div>
                          {editPayDraft.method !== 'cash' && (
                            <input
                              required
                              value={editPayDraft.transactionId}
                              onChange={(e) =>
                                setEditPayDraft({ ...editPayDraft, transactionId: e.target.value })
                              }
                              placeholder="Transaction ID *"
                              className="w-full px-2.5 py-1.5 rounded border border-emerald-300 bg-white text-xs font-mono"
                            />
                          )}
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingPaymentId(null)}
                              className="px-2.5 py-1 rounded border border-surface-outline bg-white text-[11px] font-semibold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSaveEditedPayment(historyTarget, p.id)}
                              className="px-2.5 py-1 rounded bg-primary text-white text-[11px] font-semibold disabled:opacity-50"
                            >
                              {saving ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-bold text-emerald-800 text-sm tabular-nums">
                              {formatInr(p.amount)}{' '}
                              <span className="uppercase text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-emerald-200 text-emerald-700 ml-1">
                                {p.method === 'cash' ? 'Cash' : 'Online'}
                              </span>
                            </p>
                            <p className="text-ink-secondary mt-0.5 tabular-nums">
                              Date: {p.date} · By: {p.recordedBy || 'Admin'}
                              {p.transactionId ? ` · Txn: ${p.transactionId}` : ''}
                              {p.note ? ` · ${p.note}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => downloadFeeReceiptPdf(schoolName, historyTarget, p)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-600 hover:text-white text-[11px] font-semibold"
                              title="Download / Print Receipt (PDF)"
                            >
                              <Printer className="h-3 w-3" />
                              Receipt
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPaymentId(p.id);
                                setEditPayDraft({
                                  amount: String(p.amount),
                                  date: p.date,
                                  method: p.method,
                                  transactionId: p.transactionId || '',
                                  note: p.note || '',
                                });
                              }}
                              className="p-1.5 rounded-lg text-ink-secondary hover:bg-blue-50 hover:text-primary"
                              title="Edit payment"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePayment(historyTarget, p.id)}
                              className="p-1.5 rounded-lg text-ink-muted hover:bg-red-50 hover:text-status-error"
                              title="Remove entry"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex justify-end pt-2 border-t border-surface-outline">
              <button type="button" onClick={() => setHistoryTarget(null)} className="px-4 py-2 rounded-control bg-primary text-white text-xs font-semibold">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Unsaved Fee Changes Modal */}
      {unsavedFeePromptOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-ink-primary">
                  Unsaved Changes
                </h3>
                <p className="text-xs text-ink-secondary mt-1">
                  You changed this student&apos;s bus fee without saving. Would you like to save before closing?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnsavedFeePromptOpen(false)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setUnsavedFeePromptOpen(false)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnsavedFeePromptOpen(false);
                  setFeeTarget(null);
                }}
                className="px-3.5 py-2 rounded-control border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error"
              >
                Close Without Saving
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveFeeChanges()}
                className="px-3.5 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Fee'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Centered Unsaved Payment Warning Modal */}
      {unsavedPayPromptOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-4">
          <div className="bustrack-card w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-ink-primary">
                  Unsaved Payment
                </h3>
                <p className="text-xs text-ink-secondary mt-1">
                  You entered payment details without saving. Are you sure you want to close?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnsavedPayPromptOpen(false)}
                className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-outline">
              <button
                type="button"
                onClick={() => setUnsavedPayPromptOpen(false)}
                className="px-3.5 py-2 rounded-control border border-surface-outline text-xs font-semibold text-ink-secondary hover:bg-surface-bg"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnsavedPayPromptOpen(false);
                  setPayTarget(null);
                }}
                className="px-3.5 py-2 rounded-control border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-status-error"
              >
                Close Without Saving
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void savePaymentEntry()}
                className="px-3.5 py-2 rounded-control bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Centered KPI Breakdown Details Modal */}
      {kpiModal && (() => {
        const rows =
          kpiModal === 'total'
            ? mergedFees
            : kpiModal === 'paid'
              ? mergedFees.filter((f) => f.paidAmount > 0)
              : mergedFees.filter((f) => f.remainingAmount > 0);
        const modalMeta = {
          total: {
            title: 'Total Fees Breakdown',
            valueLabel: 'Total Fee',
            valueColor: 'text-[#1E3A8A]',
            totalText: formatInr(totals.totalExpected),
          },
          paid: {
            title: 'Total Paid Breakdown',
            valueLabel: 'Paid',
            valueColor: 'text-emerald-700',
            totalText: formatInr(totals.totalPaid),
          },
          remaining: {
            title: 'Remaining Due Breakdown',
            valueLabel: 'Remaining',
            valueColor: 'text-rose-600',
            totalText: formatInr(totals.totalRemaining),
          },
          pending: {
            title: 'Students Pending Fees',
            valueLabel: 'Remaining',
            valueColor: 'text-amber-800',
            totalText: `${totals.pendingCount} student(s)`,
          },
        }[kpiModal];

        return (
          <div
            className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/55 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setKpiModal(null);
            }}
          >
            <div className="bustrack-card w-full max-w-2xl p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-display font-bold text-ink-primary">
                    {modalMeta.title}
                  </h3>
                  <p className="text-xs text-ink-secondary tabular-nums mt-0.5">
                    {rows.length} student(s) · Total:{' '}
                    <strong className={modalMeta.valueColor}>{modalMeta.totalText}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setKpiModal(null)}
                  className="p-1 rounded-lg text-ink-muted hover:bg-surface-bg"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="overflow-x-auto max-h-80 border border-surface-outline rounded-control">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 uppercase">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Student</th>
                      <th className="px-3 py-2.5 font-semibold">Parent</th>
                      <th className="px-3 py-2.5 font-semibold">Route</th>
                      <th className="px-3 py-2.5 font-semibold text-right">
                        {modalMeta.valueLabel}
                      </th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-outline">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-ink-secondary">
                          No students found in this category.
                        </td>
                      </tr>
                    ) : (
                      rows.map((f) => (
                        <tr key={f.student.studentId}>
                          <td className="px-3 py-2.5 font-semibold text-ink-primary">
                            {f.student.name}
                          </td>
                          <td className="px-3 py-2.5 text-ink-secondary">{f.guardianNames}</td>
                          <td className="px-3 py-2.5 text-ink-secondary">{f.routeName}</td>
                          <td className={`px-3 py-2.5 text-right font-bold tabular-nums ${modalMeta.valueColor}`}>
                            {formatInr(
                              kpiModal === 'total'
                                ? f.totalFee
                                : kpiModal === 'paid'
                                  ? f.paidAmount
                                  : f.remainingAmount,
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${statusBadge(f.status)}`}
                            >
                              {f.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end pt-2 border-t border-surface-outline">
                <button
                  type="button"
                  onClick={() => setKpiModal(null)}
                  className="px-4 py-2 rounded-control bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
