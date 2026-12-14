import React, { useState } from 'react';
import { Truck, Loader2, X } from 'lucide-react';
import { RequestItem } from '../types';
import { activeItems } from '../lib/requestItems';
import { cn } from '../lib/utils';

/**
 * Registre d'una entrega: per a cada article, quantes unitats han arribat ara.
 * Si amb aquesta entrega ja ha arribat tot, la comanda passa a "Rebuda";
 * si no, queda com a rebuda parcialment i es pot registrar una altra entrega més endavant.
 */
// Valoració opcional del proveïdor en rebre la comanda
export interface ReceptionEvaluation {
  punctuality: number;
  quality: number;
  incident: boolean;
  comment: string;
}

function ScoreSelector({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="space-y-1">
      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{label}</p>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(value === n ? 0 : n)}
            className={cn('w-9 h-9 rounded-lg text-xs font-black border transition-colors',
              value >= n ? 'bg-brand-primary text-white border-brand-primary' : 'border-white/10 text-slate-400 hover:text-white')}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ReceiveItemsModal({ items, isProcessing, onSubmit, onClose }: {
  items: RequestItem[];
  isProcessing: boolean;
  onSubmit: (receivedNow: Record<string, number>, notes: string, evaluation?: ReceptionEvaluation) => void;
  onClose: () => void;
}) {
  const lines = activeItems(items);
  const remainingOf = (it: RequestItem) => Math.max(0, it.quantity - (Number(it.receivedQuantity) || 0));
  const [receivedNow, setReceivedNow] = useState<Record<string, number>>(
    () => Object.fromEntries(lines.map(it => [it.id, remainingOf(it)]))
  );
  const [notes, setNotes] = useState('');
  const [evaluation, setEvaluation] = useState<ReceptionEvaluation>({ punctuality: 0, quality: 0, incident: false, comment: '' });
  const suppliers = [...new Set(lines.map(it => it.supplierName).filter(Boolean))];
  const hasEvaluation = evaluation.punctuality > 0 && evaluation.quality > 0;

  const totalNow = Object.values(receivedNow).reduce<number>((a, b) => a + (Number(b) || 0), 0);
  const completesAll = lines.every(it => (Number(receivedNow[it.id]) || 0) >= remainingOf(it));

  const setValue = (it: RequestItem, value: number) =>
    setReceivedNow(prev => ({ ...prev, [it.id]: Math.max(0, Math.min(remainingOf(it), Math.floor(value) || 0)) }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
      <div className="card max-w-2xl w-full max-h-[90vh] !overflow-y-auto p-6 md:p-8 border-brand-primary/30 shadow-2xl relative">
        <button onClick={onClose} className="absolute top-6 right-6 text-slate-500 hover:text-white" aria-label="Tancar">
          <X size={20} />
        </button>
        <h3 className="text-lg font-black text-white uppercase tracking-tight mb-2 flex items-center gap-3">
          <Truck size={20} className="text-brand-primary" /> Confirmar recepció
        </h3>
        <p className="text-xs text-slate-400 mb-6">
          Indica quantes unitats de cada article han arribat en aquesta entrega. Si encara en falten, la comanda quedarà com a rebuda parcialment i podràs registrar la resta quan arribi.
        </p>

        <form
          onSubmit={e => { e.preventDefault(); onSubmit(receivedNow, notes, hasEvaluation ? evaluation : undefined); }}
          className="space-y-4"
        >
          <ul className="rounded-2xl border border-white/5 divide-y divide-white/[0.04]">
            {lines.map(it => {
              const already = Number(it.receivedQuantity) || 0;
              const remaining = remainingOf(it);
              return (
                <li key={it.id} className="p-4 flex flex-wrap items-center gap-4">
                  <div className="flex-1 min-w-[12rem]">
                    <p className="text-sm font-bold text-white break-words">{it.description}</p>
                    <p className="text-[11px] text-slate-400">
                      Comandades: {it.quantity} · Ja rebudes: {already}
                      {remaining === 0 && <strong className="text-emerald-400"> · Completat</strong>}
                    </p>
                  </div>
                  {remaining > 0 && (
                    <label className="flex items-center gap-2 text-[11px] text-slate-400">
                      Arriben ara
                      <input
                        type="number"
                        min={0}
                        max={remaining}
                        step={1}
                        className="input-field text-xs py-2 w-20 font-bold"
                        value={receivedNow[it.id] ?? 0}
                        onChange={e => setValue(it, Number(e.target.value))}
                      />
                      <span>de {remaining}</span>
                    </label>
                  )}
                </li>
              );
            })}
          </ul>

          <div>
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
              Observacions de la recepció (opcional)
            </label>
            <textarea
              className="input-field text-xs min-h-[70px]"
              placeholder="Estat del material, albarà, incidències..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
            />
          </div>

          {suppliers.length > 0 && (
            <div className="p-4 rounded-2xl border border-white/5 bg-white/[0.02] space-y-3">
              <p className="text-xs font-bold text-white">
                Valoració del proveïdor <span className="text-slate-400 font-normal">({suppliers.join(', ')}) · opcional</span>
              </p>
              <div className="flex flex-wrap gap-6">
                <ScoreSelector label="Puntualitat" value={evaluation.punctuality} onChange={v => setEvaluation(p => ({ ...p, punctuality: v }))} />
                <ScoreSelector label="Qualitat" value={evaluation.quality} onChange={v => setEvaluation(p => ({ ...p, quality: v }))} />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={evaluation.incident} onChange={e => setEvaluation(p => ({ ...p, incident: e.target.checked }))} />
                Hi ha hagut alguna incidència (retard, material defectuós, errors a la factura...)
              </label>
              {(evaluation.incident || hasEvaluation) && (
                <input
                  className="input-field text-xs"
                  placeholder="Comentari sobre el proveïdor (opcional)"
                  maxLength={500}
                  value={evaluation.comment}
                  onChange={e => setEvaluation(p => ({ ...p, comment: e.target.value }))}
                />
              )}
              <p className="text-[10px] text-slate-500">Per desar la valoració cal puntuar la puntualitat i la qualitat. Ajuda a mantenir el registre de proveïdors homologats.</p>
            </div>
          )}

          <p className={completesAll ? 'text-xs text-emerald-400' : 'text-xs text-amber-400'}>
            {completesAll
              ? 'Amb aquesta entrega ja ha arribat tot: la comanda passarà a «Rebuda».'
              : 'Encara faltaran unitats: la comanda quedarà rebuda parcialment.'}
          </p>

          <div className="flex gap-4 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 py-3 text-xs font-black uppercase tracking-widest">
              Cancel·lar
            </button>
            <button
              type="submit"
              disabled={isProcessing || totalNow === 0}
              className="btn-primary flex-1 py-3 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isProcessing && <Loader2 size={16} className="animate-spin" />}
              <span>{completesAll ? 'Confirmar recepció' : 'Registrar entrega parcial'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
