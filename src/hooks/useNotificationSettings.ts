import { collection, onSnapshot, query, orderBy, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSharedCollection } from '../lib/sharedSnapshot';
import { NotificationSetting } from '../types';

// Una sola subscripció a la configuració d'avisos per a tota l'aplicació
const startSettings = (emit: (p: { data?: NotificationSetting[]; loading?: boolean }) => void) =>
  onSnapshot(query(collection(db, 'notificationSettings'), orderBy('createdAt', 'desc')),
    (snapshot) => {
      emit({ data: snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as NotificationSetting)), loading: false });
    },
    (err) => {
      console.error("Error carregant configuració de notificacions:", err);
      emit({ loading: false });
    }
  );

export function useNotificationSettings() {
  const { data: settings, loading } = useSharedCollection<NotificationSetting>('notificationSettings', startSettings);

  const updateSetting = async (id: string, data: Partial<NotificationSetting>) => {
    const docRef = doc(db, 'notificationSettings', id);
    await updateDoc(docRef, {
      ...data,
      updatedAt: new Date().toISOString()
    });
  };

  const initializeSettings = async (events: {id: string, name: string}[]) => {
    for (const event of events) {
      const exists = settings.some(s => s.eventKey === event.id);
      if (!exists) {
        await addDoc(collection(db, 'notificationSettings'), {
          eventKey: event.id,
          // Activats per defecte: un avís desactivat deixa d'enviar els correus del circuit
          enabled: true,
          recipientRoles: [],
          recipientEmails: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
      }
    }
  };

  return { settings, loading, updateSetting, initializeSettings };
}
