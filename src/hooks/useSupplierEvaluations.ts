import { useMemo } from 'react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSharedCollection } from '../lib/sharedSnapshot';
import { SupplierEvaluation } from '../types';

// Una sola subscripció a les valoracions de proveïdors per a tota l'aplicació
const startEvaluations = (emit: (p: { data?: SupplierEvaluation[]; loading?: boolean }) => void) =>
  onSnapshot(query(collection(db, 'supplierEvaluations')),
    snapshot => emit({
      data: snapshot.docs.map(d => ({ ...d.data(), id: d.id } as SupplierEvaluation))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      loading: false,
    }),
    err => {
      console.error('Error carregant valoracions de proveïdors:', err);
      emit({ loading: false });
    }
  );

export interface SupplierScore {
  count: number;
  punctuality: number;
  quality: number;
  incidents: number;
}

export function useSupplierEvaluations() {
  const { data: evaluations, loading } = useSharedCollection<SupplierEvaluation>('supplierEvaluations', startEvaluations);

  // Mitjanes per proveïdor (puntuacions de l'1 al 5)
  const scores = useMemo(() => {
    const map = new Map<string, SupplierScore>();
    for (const e of evaluations) {
      const s = map.get(e.supplierId) || { count: 0, punctuality: 0, quality: 0, incidents: 0 };
      s.punctuality += Number(e.punctuality) || 0;
      s.quality += Number(e.quality) || 0;
      s.incidents += e.incident ? 1 : 0;
      s.count++;
      map.set(e.supplierId, s);
    }
    for (const s of map.values()) {
      s.punctuality = Math.round((s.punctuality / s.count) * 10) / 10;
      s.quality = Math.round((s.quality / s.count) * 10) / 10;
    }
    return map;
  }, [evaluations]);

  return { evaluations, scores, loading };
}
