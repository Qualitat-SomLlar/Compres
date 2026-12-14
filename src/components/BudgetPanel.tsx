import { useMemo, useState } from 'react';
import { Wallet, Download, AlertTriangle } from 'lucide-react';
import { PurchaseRequest } from '../types';
import { normalizeAreaId } from '../constants';
import { useProjects } from '../hooks/useProjects';
import { useAnalyticCodes } from '../hooks/useAnalyticCodes';
import { importExportService } from '../services/importExportService';
import { cn } from '../lib/utils';

type GroupBy = 'area' | 'project' | 'analytic';

// Fases de l'import: en tramitació (encara pot canviar), compromès (aprovat o comanda emesa) i executat (rebut o tancat)
const IN_PROGRESS = ['pendent_coordinacio', 'pendent_direccio', 'pendent_finances'];
const COMMITTED = ['aprovada', 'comanda_emesa'];
const EXECUTED = ['rebuda', 'tancada'];

const amountOf = (r: PurchaseRequest) => Number(r.finalAmount ?? r.estimatedAmount) || 0;
const euros = (n: number) => n.toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

interface Row {
  key: string;
  label: string;
  inProgress: number;
  committed: number;
  executed: number;
  budget?: number;
  count: number;
}

/**
 * Control pressupostari: import en tramitació, compromès i executat per àrea, projecte o codi analític,
 * comparat amb el pressupost anual dels projectes i codis analítics (Admin → Super).
 */
export function BudgetPanel({ requests, getAreaName }: { requests: PurchaseRequest[]; getAreaName: (id?: string) => string }) {
  const { projects } = useProjects();
  const { analyticCodes } = useAnalyticCodes();
  const years = useMemo(() => {
    const set = new Set(requests.map(r => new Date(r.createdAt).getFullYear()).filter(y => !isNaN(y)));
    set.add(new Date().getFullYear());
    return [...set].sort((a, b) => b - a);
  }, [requests]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [groupBy, setGroupBy] = useState<GroupBy>('area');

  const rows = useMemo<Row[]>(() => {
    const map = new Map<string, Row>();
    const ofYear = requests.filter(r => new Date(r.createdAt).getFullYear() === year);
    for (const r of ofYear) {
      const isTracked = IN_PROGRESS.includes(r.status) || COMMITTED.includes(r.status) || EXECUTED.includes(r.status);
      if (!isTracked) continue;
      let key: string, label: string, budget: number | undefined;
      if (groupBy === 'area') {
        key = normalizeAreaId(r.areaId);
        label = getAreaName(key);
      } else if (groupBy === 'project') {
        key = r.projectId || '—';
        const p = projects.find(pr => pr.code === r.projectId || pr.id === r.projectId);
        label = p ? `${p.code} · ${p.name}` : (r.projectId || 'Sense projecte');
        budget = p?.budget ?? undefined;
      } else {
        key = r.analyticCode || '—';
        const ac = analyticCodes.find(a => a.code === r.analyticCode);
        label = ac ? `${ac.code} · ${ac.description}` : (r.analyticCode || 'Sense codi analític');
        budget = ac?.budget ?? undefined;
      }
      const row = map.get(key) || { key, label, inProgress: 0, committed: 0, executed: 0, budget, count: 0 };
      const amount = amountOf(r);
      if (IN_PROGRESS.includes(r.status)) row.inProgress += amount;
      else if (COMMITTED.includes(r.status)) row.committed += amount;
      else row.executed += amount;
      row.count++;
      map.set(key, row);
    }
    // Projectes i codis amb pressupost però sense cap compra aquest any també es mostren
    if (groupBy === 'project') {
      projects.filter(p => p.budget && !map.has(p.code)).forEach(p =>
        map.set(p.code, { key: p.code, label: `${p.code} · ${p.name}`, inProgress: 0, committed: 0, executed: 0, budget: p.budget ?? undefined, count: 0 }));
    }
    if (groupBy === 'analytic') {
      analyticCodes.filter(a => a.budget && !map.has(a.code)).forEach(a =>
        map.set(a.code, { key: a.code, label: `${a.code} · ${a.description}`, inProgress: 0, committed: 0, executed: 0, budget: a.budget ?? undefined, count: 0 }));
    }
    return [...map.values()].sort((a, b) => (b.committed + b.executed) - (a.committed + a.executed));
  }, [requests, year, groupBy, projects, analyticCodes, getAreaName]);

  const totals = rows.reduce((t, r) => ({
    inProgress: t.inProgress + r.inProgress, committed: t.committed + r.committed, executed: t.executed + r.executed,
  }), { inProgress: 0, committed: 0, executed: 0 });

  const exportCsv = () => {
    importExportService.exportToCSV(rows.map(r => ({
      [groupBy === 'area' ? 'Àrea' : groupBy === 'project' ? 'Projecte' : 'Codi analític']: r.label,
      'Sol·licituds': r.count,
      'En tramitació (€)': r.inProgress.toFixed(2),
      'Compromès (€)': r.committed.toFixed(2),
      'Executat (€)': r.executed.toFixed(2),
      'Pressupost (€)': r.budget != null ? r.budget.toFixed(2) : '',
      'Disponible (€)': r.budget != null ? (r.budget - r.committed - r.executed).toFixed(2) : '',
    })), `Control_pressupostari_${year}_${groupBy}`);
  };

  return (
    <section className="card p-6 md:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-black text-white uppercase tracking-widest flex items-center gap-2">
            <Wallet size={16} className="text-brand-primary" /> Control pressupostari
          </h3>
          <p className="text-xs text-slate-400 max-w-2xl">
            Import de les sol·licituds de l'any: <strong>en tramitació</strong> (pendents de validar), <strong>compromès</strong>
            (aprovat o amb comanda emesa) i <strong>executat</strong> (rebut o tancat). El pressupost de cada projecte o codi
            analític es defineix a Administració → Super.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input-field text-xs py-2" value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Any">
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className="input-field text-xs py-2" value={groupBy} onChange={e => setGroupBy(e.target.value as GroupBy)} aria-label="Agrupar per">
            <option value="area">Per àrea</option>
            <option value="project">Per projecte</option>
            <option value="analytic">Per codi analític</option>
          </select>
          <button onClick={exportCsv} className="btn-secondary flex items-center gap-2 text-[10px] py-2 px-3 font-black uppercase tracking-widest">
            <Download size={14} /> CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: 'En tramitació', value: totals.inProgress, cls: 'text-amber-400' },
          { label: 'Compromès', value: totals.committed, cls: 'text-sky-400' },
          { label: 'Executat', value: totals.executed, cls: 'text-emerald-400' },
        ].map(k => (
          <div key={k.label} className="p-4 rounded-2xl border border-white/5 bg-white/[0.02]">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{k.label}</p>
            <p className={cn('text-xl font-black', k.cls)}>{euros(k.value)}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-white/[0.05]">
              <th className="pb-3 pr-4">{groupBy === 'area' ? 'Àrea' : groupBy === 'project' ? 'Projecte' : 'Codi analític'}</th>
              <th className="pb-3 px-2 text-right">En tramitació</th>
              <th className="pb-3 px-2 text-right">Compromès</th>
              <th className="pb-3 px-2 text-right">Executat</th>
              {groupBy !== 'area' && <th className="pb-3 px-2 text-right">Pressupost</th>}
              {groupBy !== 'area' && <th className="pb-3 pl-2 min-w-[160px]">Consum</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.03]">
            {rows.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-slate-500">No hi ha sol·licituds en curs aquest any.</td></tr>
            )}
            {rows.map(r => {
              const used = r.committed + r.executed;
              const pct = r.budget ? Math.round((used / r.budget) * 100) : 0;
              const withPending = r.budget ? Math.round(((used + r.inProgress) / r.budget) * 100) : 0;
              return (
                <tr key={r.key}>
                  <td className="py-3 pr-4 font-bold text-white">{r.label} <span className="text-slate-500 font-normal">({r.count})</span></td>
                  <td className="py-3 px-2 text-right whitespace-nowrap text-amber-400">{euros(r.inProgress)}</td>
                  <td className="py-3 px-2 text-right whitespace-nowrap text-sky-400">{euros(r.committed)}</td>
                  <td className="py-3 px-2 text-right whitespace-nowrap text-emerald-400">{euros(r.executed)}</td>
                  {groupBy !== 'area' && (
                    <td className="py-3 px-2 text-right whitespace-nowrap text-slate-300">{r.budget != null ? euros(r.budget) : '—'}</td>
                  )}
                  {groupBy !== 'area' && (
                    <td className="py-3 pl-2">
                      {r.budget ? (
                        <div className="space-y-1">
                          <div className="h-2 rounded-full bg-white/5 overflow-hidden flex" aria-label={`${pct}% consumit`}>
                            <div className={cn('h-full', pct > 100 ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${Math.min(pct, 100)}%` }} />
                            <div className="h-full bg-amber-500/60" style={{ width: `${Math.max(0, Math.min(withPending, 100) - Math.min(pct, 100))}%` }} />
                          </div>
                          <p className={cn('text-[10px]', pct > 100 ? 'text-red-400' : withPending > 100 ? 'text-amber-400' : 'text-slate-400')}>
                            {pct}% consumit{withPending > pct ? ` · ${withPending}% amb el que es tramita` : ''}
                            {withPending > 100 && <AlertTriangle size={11} className="inline ml-1 -mt-0.5" />}
                          </p>
                        </div>
                      ) : <span className="text-[10px] text-slate-500">Sense pressupost</span>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
