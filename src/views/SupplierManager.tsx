import React, { useState, useRef } from 'react';
import { Supplier } from '../types';
import { 
  Users, 
  Search, 
  ShieldCheck, 
  ShieldAlert, 
  Clock, 
  Plus, 
  Filter,
  CheckCircle2,
  XCircle,
  AlertCircle,
  X,
  Save,
  Building,
  Trash2,
  Download,
  Link2
} from 'lucide-react';
import { useSuppliers } from '../hooks/useSuppliers';
import { useSupplierEvaluations } from '../hooks/useSupplierEvaluations';
import { useAuth } from '../contexts/AuthContext';
import { useRequests } from '../hooks/useRequests';
import { getSupplierHistory } from '../services/metricsService';
import { Link } from 'react-router-dom';
import { activityService } from '../services/activityService';
import { workflowService } from '../services/workflowService';
import { Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

const HISTORY_SHOWN = 5;
const formatEuros = (amount: number) => amount.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const formatDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('ca-ES') : '—');

const StatusBadge = ({ status }: { status: string }) => {
  const configs: Record<string, { label: string, color: string, icon: any }> = {
    homologat: { label: 'Homologat', color: 'bg-emerald-500/15 text-emerald-500', icon: CheckCircle2 },
    pendent_documentacio: { label: 'Pend. Documentació', color: 'bg-amber-500/15 text-amber-500', icon: Clock },
    en_revisio: { label: 'En Revisió', color: 'bg-blue-500/15 text-blue-500', icon: AlertCircle },
    bloquejat: { label: 'Bloquejat', color: 'bg-red-500/15 text-red-500', icon: XCircle },
    candidat: { label: 'Candidat', color: 'bg-amber-500/15 text-amber-400', icon: Clock },
    baixa: { label: 'De baixa', color: 'bg-slate-500/15 text-slate-400', icon: XCircle },
  };
  const config = configs[status] || { label: status, color: 'bg-white/10 text-slate-400', icon: Plus };
  const Icon = config.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider ${config.color}`}>
      <Icon size={12} />
      {config.label}
    </span>
  );
};

export default function SupplierManager() {
  const { suppliers, loading, addSupplier, updateSupplier, deleteSupplier } = useSuppliers();
  const { evaluations, scores } = useSupplierEvaluations();
  const [searchTerm, setSearchTerm] = useState('');
  const [isNewSupplierModalOpen, setIsNewSupplierModalOpen] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [showAddDocModal, setShowAddDocModal] = useState(false);
  const [docName, setDocName] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [docType, setDocType] = useState('Normatiu');
  const [isSavingDoc, setIsSavingDoc] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const { user } = useAuth();
  // Només els perfils d'administració poden crear proveïdors i editar-ne l'estat, la valoració i la documentació
  const canManageSuppliers = workflowService.isAdminProfile(user || undefined);
  const [ratingDraft, setRatingDraft] = useState<string>('');
  const { requests } = useRequests();
  const historyById = React.useMemo(
    () => new Map(suppliers.map(s => [s.id, getSupplierHistory(s, requests)])),
    [suppliers, requests]
  );
  const selectedHistory = selectedSupplier ? historyById.get(selectedSupplier.id) : undefined;

  // Eliminar el proveïdor (només Superadmin)
  const handleDeleteSupplier = async () => {
    if (!selectedSupplier || !user) return;
    if (!window.confirm(`Estàs segur que vols eliminar definitivament el proveïdor ${selectedSupplier.name}? Aquesta acció no es pot desfer.`)) return;

    setIsDeleting(true);
    try {
      await deleteSupplier(selectedSupplier.id);
      activityService.logAdminAction(
        user,
        'supplier_deleted',
        'Eliminació de Proveïdor',
        `S'ha eliminat el proveïdor ${selectedSupplier.name}${selectedSupplier.nif ? ` (${selectedSupplier.nif})` : ''}.`
      );
      toast.success('Proveïdor eliminat correctament');
      setSelectedSupplier(null);
    } catch (err) {
      console.error('Error eliminant el proveïdor:', err);
      toast.error("No s'ha pogut eliminar el proveïdor");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddDocumentLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier || !canManageSuppliers) return;
    if (!docName.trim()) {
      toast.error('Indica el nom del document');
      return;
    }
    let formattedUrl = docUrl.trim();
    if (!formattedUrl) {
      toast.error('Indica la URL del document');
      return;
    }
    if (!formattedUrl.startsWith('http://') && !formattedUrl.startsWith('https://')) {
      formattedUrl = 'https://' + formattedUrl;
    }

    setIsSavingDoc(true);
    try {
      const timestamp = Date.now();
      const newDoc = { 
        id: `doc-${timestamp}`, 
        name: docName.trim(), 
        date: new Date().toISOString().split('T')[0], 
        type: docType,
        downloadURL: formattedUrl
      };
      const updatedDocs = [...(selectedSupplier.documents || []), newDoc];
      await updateSupplier(selectedSupplier.id, { documents: updatedDocs });
      setSelectedSupplier({ ...selectedSupplier, documents: updatedDocs });
      toast.success('Document vinculat al proveïdor correctament');
      setShowAddDocModal(false);
      setDocName('');
      setDocUrl('');
    } catch (err) {
      console.error(err);
      toast.error('Error en vincular el document');
    } finally {
      setIsSavingDoc(false);
    }
  };

  const handleDeleteDocument = async (docToDelete: any) => {
    if (!selectedSupplier || !canManageSuppliers) return;
    if (!window.confirm(`Vols eliminar el document "${docToDelete.name}"?`)) return;

    try {
      const remaining = (selectedSupplier.documents || []).filter((d: any) => d.id !== docToDelete.id);
      await updateSupplier(selectedSupplier.id, { documents: remaining });
      setSelectedSupplier({ ...selectedSupplier, documents: remaining });
      toast.success("Document eliminat correctament");
    } catch (err) {
      console.error(err);
      toast.error("Error en eliminar el document");
    }
  };

  const openSupplier = (supplier: Supplier) => {
    setSelectedSupplier(supplier);
    setRatingDraft(String(supplier.rating ?? 0));
  };

  const handleStatusChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!selectedSupplier || !canManageSuppliers) return;
    const newStatus = e.target.value as any;
    try {
      await updateSupplier(selectedSupplier.id, { status: newStatus });
      setSelectedSupplier({ ...selectedSupplier, status: newStatus });
      toast.success('Estat actualitzat correctament');
    } catch (err) {
      console.error(err);
      toast.error('Error en canviar l\'estat');
    }
  };

  // La puntuació es desa en sortir del camp (o en prémer Retorn), no a cada tecla
  const commitRating = async () => {
    if (!selectedSupplier || !canManageSuppliers) return;
    const parsed = parseInt(ratingDraft, 10);
    const newRating = Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0;
    setRatingDraft(String(newRating));
    if (newRating === (selectedSupplier.rating ?? 0)) return;
    try {
      await updateSupplier(selectedSupplier.id, { rating: newRating });
      setSelectedSupplier({ ...selectedSupplier, rating: newRating });
      toast.success('Puntuació actualitzada');
    } catch (err) {
      console.error(err);
      setRatingDraft(String(selectedSupplier.rating ?? 0));
      toast.error('Error en desar la puntuació');
    }
  };

  const handleCriticalityChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!selectedSupplier || !canManageSuppliers) return;
    const newCrit = e.target.value as any;
    try {
      await updateSupplier(selectedSupplier.id, { criticality: newCrit });
      setSelectedSupplier({ ...selectedSupplier, criticality: newCrit });
      toast.success('Criticitat actualitzada');
    } catch (err) {
      console.error(err);
      toast.error('Error en desar la criticitat');
    }
  };

  const normalizeNif = (nif?: string) => (nif || '').replace(/\s+/g, '').toUpperCase();

  const handleSaveSupplier = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canManageSuppliers) return;
    const formData = new FormData(e.currentTarget);
    const nif = normalizeNif(formData.get('nif') as string);
    const duplicate = suppliers.find(s => normalizeNif(s.nif) === nif);
    if (nif && duplicate) {
      toast.error(`Ja existeix un proveïdor amb el NIF ${nif}: ${duplicate.name}.`);
      return;
    }
    const data = {
      name: ((formData.get('name') as string) || '').trim(),
      nif,
      category: formData.get('category') as string,
      email: ((formData.get('email') as string) || '').trim().toLowerCase(),
      status: 'candidat' as const,
      rating: 0,
      criticality: 'mitjana' as const,
      documents: []
    };

    setIsSaving(true);
    try {
      await addSupplier(data);
      toast.success("Proveïdor desat correctament");
      setIsNewSupplierModalOpen(false);
    } catch (err) {
      console.error(err);
      toast.error("Error en desar el proveïdor");
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-20 gap-4">
        <Loader2 className="animate-spin text-brand-primary" size={40} />
        <p className="text-slate-500 font-bold text-xs uppercase tracking-widest">Carregant proveïdors...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
             <div className="p-2.5 bg-brand-primary/10 rounded-xl text-brand-primary">
              <Building size={20} />
            </div>
            <h2 className="text-3xl font-black text-white tracking-tighter">Registre de Proveïdors</h2>
          </div>
          <p className="text-sm text-slate-500 font-medium max-w-xl">Consulta i gestiona l'homologació de col·laboradors i proveïdors actius.</p>
        </div>
        
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Cerca per nom, NIF o categoria..."
              className="input-field input-search w-64 text-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {canManageSuppliers && (
            <button
              onClick={() => setIsNewSupplierModalOpen(true)}
              className="btn-primary flex items-center gap-2 text-sm"
            >
              <Plus size={18} />
              <span>Nou Proveïdor</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {suppliers.filter(s => {
          // Cerca sense distingir majúscules ni accents (p. ex. "domotica" troba "Domòtica")
          const norm = (v?: string) => (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
          const term = norm(searchTerm.trim());
          return !term || [s.name, s.nif, s.category].some(v => norm(v).includes(term));
        }).map(supplier => (
          <div key={supplier.id} className="card p-8 flex flex-col hover:border-brand-primary/50 transition-all duration-500 group">
            <div className="flex items-start justify-between mb-8">
              <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center text-slate-500 group-hover:bg-brand-primary/10 group-hover:text-brand-primary transition-all duration-500 shadow-inner">
                <Users size={28} />
              </div>
              <StatusBadge status={supplier.status} />
            </div>

            <div className="flex-1">
              <h3 className="text-xl font-black text-white mb-2 tracking-tight">{supplier.name}</h3>
              <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-6">NIF: {supplier.nif}</p>
              
              <div className="grid grid-cols-2 gap-4 py-6 border-t border-white/[0.05] text-xs">
                <div>
                  <p className="text-slate-500 font-bold uppercase text-[9px] mb-2 tracking-tighter">Categoria</p>
                  <p className="font-bold text-slate-300 capitalize">{supplier.category}</p>
                </div>
                <div>
                  <p className="text-slate-500 font-bold uppercase text-[9px] mb-2 tracking-tighter">Criticitat</p>
                  <p className={`font-bold ${supplier.criticality === 'alta' ? 'text-red-500' : 'text-slate-300'} capitalize`}>
                    {supplier.criticality}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {historyById.get(supplier.id)?.orderCount
                  ? `${historyById.get(supplier.id)!.orderCount} comandes · ${formatEuros(historyById.get(supplier.id)!.totalSpent)} · última ${formatDate(historyById.get(supplier.id)!.lastOrderAt)}`
                  : 'Sense comandes'}
              </p>
              {scores.get(supplier.id) && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Valoració en rebre: puntualitat <strong className="text-white">{scores.get(supplier.id)!.punctuality}/5</strong> · qualitat <strong className="text-white">{scores.get(supplier.id)!.quality}/5</strong>
                  <span className="text-slate-500"> ({scores.get(supplier.id)!.count})</span>
                  {scores.get(supplier.id)!.incidents > 0 && <span className="text-amber-400"> · {scores.get(supplier.id)!.incidents} incidències</span>}
                </p>
              )}
            </div>

            <button 
              onClick={() => openSupplier(supplier)}
              className="w-full mt-6 py-3 text-xs font-black uppercase tracking-widest bg-white/5 text-slate-400 hover:bg-brand-primary/10 hover:text-brand-primary rounded-xl transition-all border border-white/[0.05] hover:border-brand-primary/20 shadow-sm"
            >
              Veure fitxa completa
            </button>
          </div>
        ))}
      </div>

      {/* New Supplier Modal */}
      {isNewSupplierModalOpen && canManageSuppliers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-[#151c2c] border border-white/10 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-white/5">
              <h3 className="text-xl font-bold text-white flex items-center gap-2"><Plus size={24} className="text-brand-primary"/> Nou Proveïdor</h3>
              <button onClick={() => setIsNewSupplierModalOpen(false)} className="p-2 hover:bg-white/5 rounded-lg text-slate-400">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier} className="p-6 overflow-y-auto space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">Nom o Raó Social <span className="text-red-500">*</span></label>
                  <input name="name" type="text" required className="input-field w-full" placeholder="Ex: Informàtica SL" />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">NIF/CIF <span className="text-red-500">*</span></label>
                  <input name="nif" type="text" required className="input-field w-full" placeholder="Ex: B12345678" />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">Categoria</label>
                  <select name="category" className="input-field w-full">
                    <option value="Material d'oficina">Material d'oficina</option>
                    <option value="Serveis Generals">Serveis Generals</option>
                    <option value="Tecnologia">Tecnologia</option>
                    <option value="Alimentació">Alimentació</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">Email de contacte</label>
                  <input name="email" type="email" className="input-field w-full" placeholder="Ex: contacte@empresa.com" />
                </div>
              </div>
              <div className="pt-6 border-t border-white/5 flex justify-end gap-3">
                <button type="button" onClick={() => setIsNewSupplierModalOpen(false)} className="btn-secondary px-6 py-2.5 text-xs font-bold uppercase tracking-widest" disabled={isSaving}>Cancel·lar</button>
                <button type="submit" className="btn-primary flex items-center gap-2 px-6 py-2.5 text-xs font-bold uppercase tracking-widest" disabled={isSaving}>
                  {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16}/>} 
                  Desar Proveïdor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Detail Modal */}
      {selectedSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-[#151c2c] border border-white/10 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-white/5">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">Fitxa de {selectedSupplier.name}</h3>
              <div className="flex items-center gap-2">
                {user?.role === 'superadmin' && (
                  <button
                    onClick={handleDeleteSupplier}
                    disabled={isDeleting}
                    className="btn-secondary py-2 px-4 rounded-xl text-[10px] font-black tracking-widest uppercase flex items-center gap-2 border-rose-500/30 text-rose-400 hover:bg-rose-500/10 transition-all disabled:opacity-50"
                    title="Eliminar definitivament el proveïdor (només Superadmin)"
                  >
                    {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    <span>Eliminar</span>
                  </button>
                )}
                <button onClick={() => setSelectedSupplier(null)} className="p-2 hover:bg-white/5 rounded-lg text-slate-400">
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto space-y-8">
              <div className="flex justify-between items-start">
                <div>
                  <h4 className="text-2xl font-black text-white">{selectedSupplier.name}</h4>
                  <p className="text-sm text-slate-400">NIF: {selectedSupplier.nif}</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Estat Homologació</p>
                  {canManageSuppliers ? (
                    <select
                      value={selectedSupplier.status}
                      onChange={handleStatusChange}
                      className="input-field py-1 px-3 text-xs font-bold bg-[#1e293b]"
                      aria-label="Estat d'homologació"
                    >
                      <option value="candidat">Candidat</option>
                      <option value="pendent_documentacio">Pend. Documentació</option>
                      <option value="en_revisio">En Revisió</option>
                      <option value="homologat">Homologat</option>
                      <option value="bloquejat">Bloquejat</option>
                      <option value="baixa">De baixa</option>
                    </select>
                  ) : (
                    <StatusBadge status={selectedSupplier.status} />
                  )}
                </div>
              </div>
              
              {/* Valoracions fetes en rebre les comandes */}
              {(() => {
                const score = scores.get(selectedSupplier.id);
                const latest = evaluations.filter(e => e.supplierId === selectedSupplier.id).slice(0, 5);
                return (
                  <div className="p-4 bg-white/[0.02] rounded-xl border border-white/5 space-y-2">
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Valoració en rebre les comandes</p>
                    {score ? (
                      <>
                        <p className="text-sm text-white">
                          Puntualitat <strong>{score.punctuality}/5</strong> · Qualitat <strong>{score.quality}/5</strong>
                          <span className="text-slate-400 text-xs"> · {score.count} valoracions{score.incidents > 0 ? ` · ${score.incidents} amb incidència` : ''}</span>
                        </p>
                        <ul className="space-y-1">
                          {latest.map(e => (
                            <li key={e.id} className="text-[11px] text-slate-400">
                              {new Date(e.createdAt).toLocaleDateString('ca-ES')} · {e.requestCode} · P {e.punctuality}/5 · Q {e.quality}/5
                              {e.incident && <span className="text-amber-400"> · incidència</span>}
                              {e.comment ? ` — ${e.comment}` : ''}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500">Encara no té valoracions. Es fan en confirmar la recepció d'una comanda.</p>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-3 gap-4 p-4 bg-white/[0.02] rounded-xl border border-white/5">
                <div>
                  <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Categoria</p>
                  <p className="text-sm text-white font-medium capitalize">{selectedSupplier.category}</p>
                </div>
                <div>
                  <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Criticitat</p>
                  {canManageSuppliers ? (
                    <select
                      value={selectedSupplier.criticality}
                      onChange={handleCriticalityChange}
                      aria-label="Criticitat"
                      className={`input-field w-full py-1 px-2 text-xs font-bold capitalize bg-[#1e293b] ${selectedSupplier.criticality === 'alta' ? 'text-red-500' : 'text-white'}`}
                    >
                      <option value="baixa">Baixa</option>
                      <option value="mitjana">Mitjana</option>
                      <option value="alta">Alta</option>
                    </select>
                  ) : (
                    <p className={`text-sm font-medium capitalize ${selectedSupplier.criticality === 'alta' ? 'text-red-500' : 'text-white'}`}>{selectedSupplier.criticality}</p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Puntuació (0-100)</p>
                  {canManageSuppliers ? (
                    <input
                      type="number"
                      min="0" max="100"
                      value={ratingDraft}
                      onChange={(e) => setRatingDraft(e.target.value)}
                      onBlur={commitRating}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                      aria-label="Puntuació del proveïdor (0-100)"
                      className="input-field w-full py-1 px-2 text-xs font-bold bg-[#1e293b]"
                    />
                  ) : (
                    <p className="text-sm text-white font-medium">{selectedSupplier.rating ?? 0}</p>
                  )}
                </div>
              </div>

              {[selectedSupplier.contactPerson, selectedSupplier.email, selectedSupplier.phone, selectedSupplier.address, selectedSupplier.zone, selectedSupplier.notes].some(Boolean) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-white/[0.02] rounded-xl border border-white/5">
                  {[
                    { label: 'Persona de contacte', value: selectedSupplier.contactPerson },
                    { label: 'Correu', value: selectedSupplier.email },
                    { label: 'Telèfon', value: selectedSupplier.phone },
                    { label: 'Zona de treball', value: selectedSupplier.zone },
                    { label: 'Domicili fiscal', value: selectedSupplier.address },
                    { label: 'Observacions', value: selectedSupplier.notes },
                  ].filter(field => field.value).map(field => (
                    <div key={field.label} className="min-w-0">
                      <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">{field.label}</p>
                      <p className="text-sm text-white font-medium break-words whitespace-pre-line">{field.value}</p>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3 border-b border-white/5 pb-2">Historial de compres</h5>
                <div className="grid grid-cols-3 gap-4 mb-3">
                  {[
                    { label: 'Comandes', value: String(selectedHistory?.orderCount || 0) },
                    { label: 'Import total', value: formatEuros(selectedHistory?.totalSpent || 0) },
                    { label: 'Última compra', value: formatDate(selectedHistory?.lastOrderAt) },
                  ].map(stat => (
                    <div key={stat.label} className="p-3 bg-white/[0.02] rounded-xl border border-white/5">
                      <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">{stat.label}</p>
                      <p className="text-sm text-white font-bold">{stat.value}</p>
                    </div>
                  ))}
                </div>
                {selectedHistory && selectedHistory.orderCount > 0 ? (
                  <div className="divide-y divide-white/5">
                    {selectedHistory.orders.slice(0, HISTORY_SHOWN).map(({ request: r, date, amount }) => (
                      <Link key={r.id} to={`/compres/${r.id}`} className="flex items-center gap-3 py-2 text-xs hover:text-brand-primary">
                        <span className="font-black text-brand-primary shrink-0 w-24">{r.code || r.id}</span>
                        <span className="flex-1 min-w-0 truncate text-slate-300">{r.itemDescription}</span>
                        <span className="text-slate-500 shrink-0">{formatDate(date)}</span>
                        <span className="font-bold text-white shrink-0">{formatEuros(amount)}</span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Encara no s'ha emès cap comanda a aquest proveïdor.</p>
                )}
              </div>

              <div>
                <div className="flex justify-between items-center mb-3 border-b border-white/5 pb-2">
                  <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Documentació i Enllaços</h5>
                  {canManageSuppliers && (
                    <button
                      onClick={() => setShowAddDocModal(true)}
                      className="btn-secondary text-[10px] font-black uppercase tracking-widest py-1.5 px-3 flex items-center gap-1.5 border-brand-primary/30 text-brand-primary hover:bg-brand-primary/10"
                    >
                      <Link2 size={12} />
                      <span>+ Vincular Document (URL)</span>
                    </button>
                  )}
                </div>

                {showAddDocModal && canManageSuppliers && (
                  <form onSubmit={handleAddDocumentLink} className="p-4 rounded-xl bg-white/[0.02] border border-white/5 space-y-3 mb-4 animate-in fade-in">
                    <div className="flex items-center justify-between pb-1 border-b border-white/5">
                      <span className="text-[10px] font-black text-white uppercase tracking-wider">Vincular Enllaç de Document</span>
                      <button type="button" onClick={() => setShowAddDocModal(false)} className="text-slate-500 hover:text-white">
                        <X size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">Nom del Document *</label>
                        <input 
                          type="text" 
                          placeholder="Ex: Certificat Bancari, NIF..." 
                          className="input-field text-xs py-1.5"
                          value={docName}
                          onChange={e => setDocName(e.target.value)}
                          required
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">Tipus</label>
                        <select 
                          className="input-field text-xs py-1.5"
                          value={docType}
                          onChange={e => setDocType(e.target.value)}
                        >
                          <option value="Normatiu">Normatiu / Compliance</option>
                          <option value="Contracte">Contracte</option>
                          <option value="Fiscal / NIF">Fiscal / NIF</option>
                          <option value="Bancari">Dades Bancàries</option>
                          <option value="Altres">Altres</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">URL (SharePoint / Web) *</label>
                        <input 
                          type="url" 
                          placeholder="https://..." 
                          className="input-field text-xs py-1.5 font-mono"
                          value={docUrl}
                          onChange={e => setDocUrl(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button 
                        type="button" 
                        onClick={() => setShowAddDocModal(false)}
                        className="btn-secondary py-1 px-3 text-[10px]"
                      >
                        Cancel·lar
                      </button>
                      <button 
                        type="submit" 
                        disabled={isSavingDoc}
                        className="btn-primary py-1 px-3 text-[10px] font-black uppercase flex items-center gap-1.5"
                      >
                        {isSavingDoc ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />}
                        <span>Desar Enllaç</span>
                      </button>
                    </div>
                  </form>
                )}
                
                {selectedSupplier.documents && selectedSupplier.documents.length > 0 ? (
                  <div className="space-y-2">
                    {selectedSupplier.documents.map((doc: any) => (
                      <div key={doc.id} className="flex justify-between items-center p-3 bg-white/[0.02] border border-white/5 rounded-xl">
                        <div className="flex items-center gap-3">
                          <ShieldCheck size={16} className="text-emerald-500" />
                          <div>
                            <p className="text-xs font-bold text-white">{doc.name}</p>
                            <p className="text-[10px] text-slate-500">{doc.date} · {doc.type}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {doc.downloadURL && (
                            <a 
                              href={doc.downloadURL} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              download={doc.name}
                              className="p-1.5 text-slate-400 hover:text-brand-primary hover:bg-brand-primary/10 rounded-lg transition-colors"
                              title="Descarregar / Veure document"
                            >
                              <Download size={14} />
                            </a>
                          )}
                          {canManageSuppliers && (
                            <button
                              onClick={() => handleDeleteDocument(doc)}
                              className="p-1.5 text-slate-600 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
                              title="Eliminar document"
                              aria-label={`Eliminar el document ${doc.name}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-8 text-center bg-white/[0.01] border border-white/5 rounded-xl border-dashed">
                    <p className="text-xs text-slate-500 font-medium">No hi ha documents adjunts per aquest proveïdor.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
