import { useState } from 'react';
import { collection, getDocs, doc, writeBatch } from 'firebase/firestore';
import { Wrench, Loader2, Search, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { db } from '../../lib/firebase';
import { getHierarchyRole, normalizeAreaId } from '../../constants';
import { useAuth } from '../../contexts/AuthContext';
import { activityService } from '../../services/activityService';

/**
 * Manteniment de dades (només Superadmin).
 * Les regles de seguretat comparen el rol, el nivell, l'àrea i l'estat tal com estan desats.
 * L'aplicació, en canvi, normalitza en memòria els valors antics, de manera que una persona pot
 * veure un botó que després les regles rebutgen. Aquesta eina desa els valors canònics.
 */

const CANONICAL_ROLES: Record<string, string> = {
  gerencia: 'gerencia',
  responsablearea: 'direccio_area', direccio: 'direccio_area', direccio_area: 'direccio_area',
  coordinacio: 'coordinacio', coordinador: 'coordinacio',
  finances: 'finances', finanzas: 'finances', administracio: 'finances',
  superadmin: 'superadmin', admin: 'superadmin',
  admin_compres: 'admin_compres',
  comptabilitat: 'comptabilitat',
  tecnico: 'tecnic', tecnic: 'tecnic',
};

const CANONICAL_STATUS: Record<string, string> = {
  autorizado: 'aprovada', aprobada: 'aprovada',
  pendiente: 'pendent_coordinacio', pendent: 'pendent_coordinacio',
  rechazado: 'rebutjada',
  borrador: 'esborrany',
};

interface Change {
  collection: 'users' | 'purchaseRequests';
  id: string;
  label: string;
  update?: Record<string, unknown>;
  // Pre-registre amb identificador aleatori: es copia a users/{correu} i s'esborra l'antic
  rekeyTo?: string;
  data?: Record<string, unknown>;
}

// Identificador generat per addDoc (20 caràcters): els perfils reals fan servir l'UID (28)
const isRandomDocId = (id: string) => id.length === 20 && !id.includes('@');

export function DataMaintenance() {
  const { user } = useAuth();
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [changes, setChanges] = useState<Change[] | null>(null);

  const scan = async () => {
    setScanning(true);
    try {
      const found: Change[] = [];
      const [usersSnap, requestsSnap] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'purchaseRequests')),
      ]);

      for (const d of usersSnap.docs) {
        const raw = d.data() as Record<string, any>;
        const email = String(raw.email || '').toLowerCase().trim();
        const update: Record<string, unknown> = {};
        const rawRole = String(raw.role || '').toLowerCase().trim();
        const role = CANONICAL_ROLES[rawRole] || (rawRole || 'tecnic');
        if (raw.role !== role) update.role = role;
        if (typeof raw.hierarchyLevel !== 'number') update.hierarchyLevel = getHierarchyRole(role).level;
        if (raw.areaId) {
          const area = normalizeAreaId(raw.areaId);
          if (area !== raw.areaId) update.areaId = area;
        }
        if (raw.email && email !== raw.email) update.email = email;

        if (isRandomDocId(d.id) && email) {
          found.push({
            collection: 'users', id: d.id, label: `Pre-registre ${email}: es mou a l'identificador del correu`,
            rekeyTo: email, data: { ...raw, ...update, email },
          });
        } else if (Object.keys(update).length > 0) {
          found.push({ collection: 'users', id: d.id, label: `${email || d.id}: ${Object.keys(update).join(', ')}`, update });
        }
      }

      for (const d of requestsSnap.docs) {
        const raw = d.data() as Record<string, any>;
        const update: Record<string, unknown> = {};
        const status = String(raw.status || '').toLowerCase().trim();
        if (!status) update.status = 'pendent_coordinacio';
        else if (CANONICAL_STATUS[status] && raw.status !== CANONICAL_STATUS[status]) update.status = CANONICAL_STATUS[status];
        if (!raw.createdByUserId && raw.requesterId) update.createdByUserId = String(raw.requesterId);
        if (!raw.requestingTechnicianId && raw.requesterId) update.requestingTechnicianId = String(raw.requesterId);
        if (raw.areaId) {
          const area = normalizeAreaId(raw.areaId);
          if (area !== raw.areaId) update.areaId = area;
        }
        if (Object.keys(update).length > 0) {
          found.push({ collection: 'purchaseRequests', id: d.id, label: `${raw.code || d.id}: ${Object.keys(update).join(', ')}`, update });
        }
      }
      setChanges(found);
      if (found.length === 0) toast.success('Les dades ja estan normalitzades');
    } catch (err) {
      console.error(err);
      toast.error("No s'han pogut revisar les dades");
    } finally {
      setScanning(false);
    }
  };

  const apply = async () => {
    if (!changes || changes.length === 0) return;
    if (!window.confirm(`Es modificaran ${changes.length} documents. Vols continuar?`)) return;
    setApplying(true);
    try {
      // Lots de 200 canvis (com a màxim 400 operacions: el límit d'un lot de Firestore és 500)
      for (let i = 0; i < changes.length; i += 200) {
        const batch = writeBatch(db);
        for (const c of changes.slice(i, i + 200)) {
          if (c.rekeyTo && c.data) {
            const { id: _oldId, ...rest } = c.data;
            batch.set(doc(db, 'users', c.rekeyTo), { ...rest, updatedAt: new Date().toISOString() }, { merge: true });
            batch.delete(doc(db, 'users', c.id));
          } else if (c.update) {
            batch.update(doc(db, c.collection, c.id), { ...c.update, updatedAt: new Date().toISOString() });
          }
        }
        await batch.commit();
      }
      if (user) {
        activityService.logAdminAction(user, 'user_updated', 'Manteniment de dades',
          `S'han normalitzat ${changes.length} documents (rols, nivells, àrees, estats i pre-registres).`);
      }
      toast.success(`${changes.length} documents normalitzats`);
      setChanges([]);
    } catch (err) {
      console.error(err);
      toast.error("No s'han pogut aplicar tots els canvis. Torna a revisar les dades.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="p-8 space-y-6">
      <div className="space-y-2">
        <h3 className="text-sm font-black text-white uppercase tracking-widest flex items-center gap-2">
          <Wrench size={16} className="text-brand-primary" /> Manteniment de dades
        </h3>
        <p className="text-xs text-slate-400 max-w-2xl">
          Revisa les persones usuàries i les sol·licituds i desa els valors canònics que fan servir les regles de
          seguretat: rols i nivells, àrees, correus en minúscules, estats antics i pre-registres amb un identificador
          antic. Primer es mostra què canviaria; no es modifica res fins que ho confirmes.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <button onClick={scan} disabled={scanning || applying} className="btn-secondary flex items-center gap-2 text-xs py-2.5 px-5 font-black uppercase tracking-widest disabled:opacity-50">
          {scanning ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Revisar dades
        </button>
        {changes && changes.length > 0 && (
          <button onClick={apply} disabled={applying} className="btn-primary flex items-center gap-2 text-xs py-2.5 px-5 font-black uppercase tracking-widest disabled:opacity-50">
            {applying ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Aplicar {changes.length} canvis
          </button>
        )}
      </div>

      {changes && changes.length > 0 && (
        <ul className="max-h-96 overflow-y-auto divide-y divide-white/5 rounded-2xl border border-white/5 text-xs">
          {changes.map(c => (
            <li key={`${c.collection}/${c.id}`} className="px-4 py-2 text-slate-300">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 mr-2">
                {c.collection === 'users' ? 'Usuari' : 'Sol·licitud'}
              </span>
              {c.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
