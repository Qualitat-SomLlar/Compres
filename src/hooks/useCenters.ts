import { collection, onSnapshot, query, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSharedCollection } from '../lib/sharedSnapshot';
import { DestinationCenter } from '../types';

// Una sola subscripció als centres per a tota l'aplicació.
// Ordenem en memòria per evitar errors si no hi ha índexs a Firestore
const startCenters = (emit: (p: { data?: DestinationCenter[]; loading?: boolean }) => void) =>
  onSnapshot(query(collection(db, 'centers')),
    (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      } as DestinationCenter)).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      emit({ data, loading: false });
    },
    (err) => {
      console.error("Error carregant centres:", err);
      emit({ loading: false });
    }
  );

export function useCenters() {
  const { data: centers, loading } = useSharedCollection<DestinationCenter>('centers', startCenters);

  const addCenter = async (data: Omit<DestinationCenter, 'id' | 'createdAt' | 'updatedAt'>) => {
    await addDoc(collection(db, 'centers'), {
      ...data,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  };

  const updateCenter = async (id: string, data: Partial<DestinationCenter>) => {
    const docRef = doc(db, 'centers', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date().toISOString()
    });
  };

  const deleteCenter = async (id: string) => {
    const docRef = doc(db, 'centers', id);
    await deleteDoc(docRef);
  };

  return { centers, loading, addCenter, updateCenter, deleteCenter };
}
