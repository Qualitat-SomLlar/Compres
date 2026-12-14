import { useMemo } from 'react';
import { collection, onSnapshot, addDoc, doc, updateDoc, query, orderBy, where, getDocs, getDoc, writeBatch, runTransaction, FieldValue } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSharedCollection } from '../lib/sharedSnapshot';
import { PurchaseRequest, RequestStatus } from '../types';
import { THREE_QUOTES_THRESHOLD } from '../constants';

const normalizeStatus = (rawStatus: any): RequestStatus => {
  const s = String(rawStatus || '').toLowerCase().trim();
  if (s === 'autorizado' || s === 'aprobada') return 'aprovada';
  if (s === 'pendiente' || s === 'pendent') return 'pendent_coordinacio';
  if (s === 'rechazado' || s === 'rebutjada') return 'rebutjada';
  if (s === 'borrador') return 'esborrany';
  return (rawStatus as RequestStatus) || 'pendent_coordinacio';
};

const toRequest = (id: string, raw: any): PurchaseRequest => {
  const estimated = Number(raw.estimatedAmount ?? raw.importeEstimado ?? 0);
  const final = raw.finalAmount !== undefined && raw.finalAmount !== null ? Number(raw.finalAmount) : undefined;
  return {
    ...raw,
    id: String(id),
    code: raw.code || `PR-${id.slice(0, 6).toUpperCase()}`,
    itemDescription: raw.itemDescription || raw.detalles || raw.description || 'Sol·licitud de compra',
    estimatedAmount: isNaN(estimated) ? 0 : estimated,
    finalAmount: final !== undefined && !isNaN(final) ? final : undefined,
    status: normalizeStatus(raw.status),
    areaId: raw.areaId || 'social',
    analyticCode: raw.analyticCode || raw.codigoAnalitico || '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    createdByUserId: raw.createdByUserId || String(raw.requesterId || ''),
    createdByUserName: raw.createdByUserName || 'Usuari Som Llar',
    createdByUserEmail: raw.createdByUserEmail || '',
    requestingTechnicianId: raw.requestingTechnicianId || String(raw.requesterId || ''),
    requestingTechnicianName: raw.requestingTechnicianName || raw.requesterName || 'Sol·licitant',
    requestingTechnicianEmail: raw.requestingTechnicianEmail || '',
    requiresThreeQuotes: !!(raw.requiresThreeQuotes || (estimated >= THREE_QUOTES_THRESHOLD)),
    urgency: raw.urgency || 'normal',
    attachmentsCount: Number(raw.attachmentsCount || 0),
    quotesCount: Number(raw.quotesCount || 0),
    supplierName: raw.supplierName || raw.proveedor || '',
    productUrl: raw.productUrl || '',
  } as PurchaseRequest;
};

// Una sola subscripció a les sol·licituds per a tota l'aplicació
const startRequests = (emit: (p: { data?: PurchaseRequest[]; loading?: boolean; error?: string | null }) => void) =>
  onSnapshot(
    query(collection(db, 'purchaseRequests'), orderBy('createdAt', 'desc')),
    snapshot => emit({ data: snapshot.docs.map(d => toRequest(d.id, d.data())), loading: false, error: null }),
    err => {
      console.error('Error carregant sol·licituds Firestore:', err);
      emit({ loading: false, error: 'Error de connexió a la base de dades' });
    }
  );

// Valors acceptats a updateRequest: camps de la sol·licitud o deleteField() per esborrar-los
export type RequestUpdate = { [K in keyof PurchaseRequest]?: PurchaseRequest[K] | FieldValue };

// Número més alt ja fet servir aquest any (per inicialitzar el comptador la primera vegada)
async function highestCodeNumber(prefix: string): Promise<number> {
  const snap = await getDocs(query(
    collection(db, 'purchaseRequests'),
    where('code', '>=', prefix),
    where('code', '<', prefix + '')
  ));
  return snap.docs.reduce((max, d) => {
    const n = parseInt(String(d.data().code || '').replace(prefix, ''), 10);
    return !isNaN(n) && n > max ? n : max;
  }, 0);
}

export function useRequests() {
  const { data: requests, loading, error } = useSharedCollection<PurchaseRequest>('purchaseRequests', startRequests);

  const getRequestById = (id: string) => {
    return requests.find(r => r.id === id);
  };

  /**
   * Codi correlatiu PR-AAAA-NNN amb un comptador transaccional (counters/purchaseRequests-AAAA),
   * perquè dues persones que creen una sol·licitud alhora no rebin el mateix codi.
   */
  const nextRequestCode = async (): Promise<string> => {
    const year = new Date().getFullYear();
    const prefix = `PR-${year}-`;
    const counterRef = doc(db, 'counters', `purchaseRequests-${year}`);
    const existing = await getDoc(counterRef);
    const seed = existing.exists() ? 0 : await highestCodeNumber(prefix);
    const value = await runTransaction(db, async tx => {
      const snap = await tx.get(counterRef);
      const next = snap.exists() ? (Number(snap.data().value) || 0) + 1 : seed + 1;
      if (snap.exists()) tx.update(counterRef, { value: next, updatedAt: new Date().toISOString() });
      else tx.set(counterRef, { value: next, updatedAt: new Date().toISOString() });
      return next;
    });
    return `${prefix}${String(value).padStart(3, '0')}`;
  };

  const addRequest = async (newRequest: Omit<PurchaseRequest, 'id' | 'createdAt' | 'updatedAt'>) => {
    const nextCode = newRequest.code || await nextRequestCode();

    const requestData = {
      ...newRequest,
      code: nextCode,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const docRef = await addDoc(collection(db, 'purchaseRequests'), requestData);
    return { id: docRef.id, ...requestData } as PurchaseRequest;
  };

  const updateRequest = async (id: string, data: RequestUpdate) => {
    const docRef = doc(db, 'purchaseRequests', id);
    // Els camps undefined no s'envien (Firestore no els admet); per esborrar-ne un, cal deleteField()
    const cleanData: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        cleanData[key] = value;
      }
    }
    await updateDoc(docRef, cleanData);
  };

  // Elimina l'expedient juntament amb els seus adjunts i pressupostos (només Superadmin per regles)
  const deleteRequest = async (id: string) => {
    const [attachmentsSnap, quotesSnap, commentsSnap] = await Promise.all([
      getDocs(query(collection(db, 'attachments'), where('purchaseRequestId', '==', id))),
      getDocs(query(collection(db, 'quotes'), where('requestId', '==', id))),
      getDocs(query(collection(db, 'requestComments'), where('requestId', '==', id)))
    ]);
    const batch = writeBatch(db);
    attachmentsSnap.docs.forEach(d => batch.delete(d.ref));
    quotesSnap.docs.forEach(d => batch.delete(d.ref));
    commentsSnap.docs.forEach(d => batch.delete(d.ref));
    batch.delete(doc(db, 'purchaseRequests', id));
    await batch.commit();
  };

  // KPIs i càlculs
  const stats = useMemo(() => {
    return {
      totalSpend: requests.reduce((acc, curr) => acc + (curr.estimatedAmount || 0), 0),
      pendingApprovals: requests.filter(r => (r.status || '').includes('pendent')).length,
      urgentCount: requests.filter(r => r.urgency === 'alta' || r.urgency === 'critica').length,
      totalRequests: requests.length,
      approvedCount: requests.filter(r => r.status === 'aprovada').length,
    };
  }, [requests]);

  return {
    requests,
    loading,
    error,
    stats,
    getRequestById,
    addRequest,
    updateRequest,
    deleteRequest
  };
}
