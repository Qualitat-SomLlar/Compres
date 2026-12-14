import { doc, runTransaction, addDoc, collection } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { PurchaseRequest, User, DestinationCenter } from '../types';
import { workflowService, receptionEmails } from './workflowService';
import { emailService } from './emailService';

/**
 * Recordatoris automàtics: cada 5 dies sense moviment, qui té la tasca d'un expedient
 * rep un correu i un avís a l'aplicació.
 *
 * L'aplicació no té servidor, així que els recordatoris s'envien quan algú obre l'aplicació
 * (com a molt una vegada al dia per navegador). Abans d'enviar, cada expedient es "reserva" amb
 * una transacció que desa lastReminderAt: si dues persones obren l'aplicació alhora, només
 * una envia el recordatori.
 */
export const REMINDER_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
// Màxim d'expedients per execució: el webhook de correu limita els enviaments per minut
const MAX_PER_RUN = 10;
const RUN_KEY = 'somllar_reminders_last_run';

const PENDING_STATUSES = ['pendent_coordinacio', 'pendent_direccio', 'pendent_finances', 'aprovada', 'comanda_emesa', 'rebuda', 'retornada'];

// Última activitat: l'últim canvi de l'expedient o l'últim recordatori
const lastActivity = (r: PurchaseRequest) =>
  Math.max(new Date(r.updatedAt || 0).getTime() || 0, new Date(r.lastReminderAt || 0).getTime() || 0);

export const isReminderDue = (r: PurchaseRequest, now = Date.now()) =>
  PENDING_STATUSES.includes(r.status) && now - lastActivity(r) >= REMINDER_DAYS * DAY_MS;

const alreadyRanToday = () => {
  try {
    return localStorage.getItem(RUN_KEY) === new Date().toDateString();
  } catch {
    return false;
  }
};
const markRanToday = () => {
  try { localStorage.setItem(RUN_KEY, new Date().toDateString()); } catch { /* sense emmagatzematge */ }
};

export async function runReminders(
  requests: PurchaseRequest[],
  users: User[],
  centers: DestinationCenter[],
  currentUser: User
): Promise<number> {
  if (alreadyRanToday()) return 0;
  markRanToday();

  const now = Date.now();
  const due = requests.filter(r => isReminderDue(r, now)).slice(0, MAX_PER_RUN);
  let sent = 0;

  for (const request of due) {
    const recipients = workflowService.getTaskRecipients(request, users, receptionEmails(request, centers));
    if (recipients.length === 0) continue;

    // Reserva: només continua qui aconsegueix desar el recordatori
    const reserved = await runTransaction(db, async tx => {
      const ref = doc(db, 'purchaseRequests', request.id);
      const snap = await tx.get(ref);
      if (!snap.exists()) return false;
      const fresh = { ...request, ...snap.data() } as PurchaseRequest;
      if (fresh.status !== request.status || !isReminderDue(fresh, now)) return false;
      tx.update(ref, { lastReminderAt: new Date(now).toISOString() });
      return true;
    }).catch(err => {
      // Sense permís (persona no implicada) o conflicte: ja ho farà algú altre
      console.warn("No s'ha pogut reservar el recordatori:", err?.code || err);
      return false;
    });
    if (!reserved) continue;

    const days = Math.floor((now - (new Date(request.updatedAt || 0).getTime() || now)) / DAY_MS);
    for (const r of recipients) {
      try {
        await emailService.sendPendingApprovalNotification(request, r.email, r.roleName || '', undefined, {
          task: r.task, eventKey: 'recordatori', reminderDays: Math.max(days, REMINDER_DAYS),
        });
        if (r.userId && r.userId !== currentUser.id) {
          await addDoc(collection(db, 'notifications'), {
            userId: r.userId,
            title: `Recordatori: ${request.code || request.id}`,
            message: `Aquest expedient espera la teva acció des de fa ${Math.max(days, REMINDER_DAYS)} dies.`,
            type: 'warning',
            requestId: request.id,
            read: false,
            createdAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        console.warn("No s'ha pogut enviar un recordatori:", err);
      }
    }
    sent++;
  }
  return sent;
}
