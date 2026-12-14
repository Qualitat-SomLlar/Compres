import { useMemo, useState } from 'react';
import { Loader2, Network, Building2, AlertTriangle } from 'lucide-react';
import { useUsers } from '../../hooks/useUsers';
import { useAreas } from '../../hooks/useAreas';
import { useHierarchyLevels } from '../../hooks/useHierarchyLevels';
import { normalizeAreaId } from '../../constants';
import { cn } from '../../lib/utils';
import { User, HierarchyRoleConfig } from '../../types';

/**
 * Organigrama de les persones usuàries: a dalt els càrrecs d'àmbit global (Gerència, Finances,
 * Compres, Comptabilitat, Superadmin) i a sota una columna per àrea amb els seus nivells
 * (Direcció d'Àrea, Coordinació, Sol·licitants), de més amunt a més avall.
 * Marca les àrees sense coordinació o sense direcció activa, que el circuit cobreix amb el nivell superior.
 */
export function OrgChart() {
  const { users, loading: loadingUsers } = useUsers();
  const { areas, loading: loadingAreas, getAreaName } = useAreas();
  const { hierarchyLevels, loading: loadingLevels, getHierarchyRole } = useHierarchyLevels();
  const [showInactive, setShowInactive] = useState(false);

  const roleOf = (u: User): HierarchyRoleConfig =>
    hierarchyLevels.find(l => l.key === u.role) || getHierarchyRole(u.hierarchyLevel || u.role);

  const { globalRows, areaColumns } = useMemo(() => {
    const visible = users.filter(u => showInactive || u.active !== false);
    const isGlobal = (u: User) => roleOf(u).scope === 'global' || (u.hierarchyLevel || 0) >= 4;

    // Càrrecs globals agrupats per nivell (de més alt a més baix)
    const global = visible.filter(isGlobal);
    const globalLevels = [...new Set(global.map(u => roleOf(u).key))]
      .map(key => ({ config: hierarchyLevels.find(l => l.key === key) || roleOf(global.find(u => roleOf(u).key === key)!), people: global.filter(u => roleOf(u).key === key) }))
      .sort((a, b) => b.config.level - a.config.level);

    // Una columna per àrea (les de l'administració i les que tenen persones encara que no hi siguin)
    const areaIds = [...new Set([
      ...areas.map(a => normalizeAreaId(a.id)),
      ...visible.filter(u => !isGlobal(u)).map(u => normalizeAreaId(u.areaId)),
    ])];
    const columns = areaIds.map(areaId => {
      const people = visible.filter(u => !isGlobal(u) && normalizeAreaId(u.areaId) === areaId);
      const byLevel = (level: number) => people.filter(u => (u.hierarchyLevel || roleOf(u).level) === level);
      const active = (list: User[]) => list.filter(u => u.active !== false);
      return {
        areaId,
        name: getAreaName(areaId),
        directors: byLevel(3),
        coordinators: byLevel(2),
        requesters: people.filter(u => ![2, 3].includes(u.hierarchyLevel || roleOf(u).level)),
        missingDirection: active(byLevel(3)).length === 0,
        missingCoordination: active(byLevel(2)).length === 0,
        total: people.length,
      };
    }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ca'));

    return { globalRows: globalLevels, areaColumns: columns };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, areas, hierarchyLevels, showInactive]);

  if (loadingUsers || loadingAreas || loadingLevels) {
    return (
      <div className="flex flex-col items-center justify-center p-20 gap-4">
        <Loader2 className="animate-spin text-brand-primary" size={40} />
        <p className="text-slate-500 font-bold text-xs uppercase tracking-widest">Carregant organigrama...</p>
      </div>
    );
  }

  const renderPerson = (u: User) => {
    const cfg = roleOf(u);
    return (
      <div key={u.id} className={cn(
        "flex items-center gap-2.5 p-2.5 rounded-xl border bg-white/[0.02] border-white/5 min-w-0",
        u.active === false && "opacity-50"
      )}>
        <div className="w-8 h-8 shrink-0 rounded-full bg-brand-primary/10 border border-brand-primary/20 flex items-center justify-center text-xs font-bold text-brand-primary">
          {(u.name || 'U').charAt(0)}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-white truncate" title={u.name}>{u.name}</p>
          <p className="text-[10px] text-slate-400 truncate" title={u.email}>{u.email}</p>
          <span className={cn("inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[9px] font-black border", cfg.badgeColor)}>
            {cfg.code} · {cfg.label}{u.active === false ? ' · Inactiu' : ''}
          </span>
        </div>
      </div>
    );
  };

  const LevelBlock = ({ title, people, warning }: { title: string; people: User[]; warning?: string }) => (
    <div className="space-y-2">
      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{title} <span className="text-slate-500">({people.length})</span></p>
      {people.length > 0
        ? <div className="space-y-2">{people.map(renderPerson)}</div>
        : warning
          ? <p className="flex items-start gap-1.5 text-[10px] text-amber-400"><AlertTriangle size={12} className="shrink-0 mt-0.5" />{warning}</p>
          : <p className="text-[10px] text-slate-500 italic">Ningú</p>}
    </div>
  );

  return (
    <div className="p-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-black text-white uppercase tracking-widest flex items-center gap-2">
            <Network size={16} className="text-brand-primary" /> Organigrama
          </h3>
          <p className="text-xs text-slate-400 max-w-2xl">
            Càrrecs d'àmbit global i, per a cada àrea, la direcció, la coordinació i les persones sol·licitants.
            Les àrees sense coordinació o direcció activa es marquen en groc: el circuit les cobreix amb el nivell superior.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
          Mostrar comptes inactius
        </label>
      </div>

      {/* Àmbit global */}
      <section className="space-y-3">
        <p className="text-[10px] font-black uppercase tracking-widest text-brand-primary">Àmbit global (Som Llar)</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {globalRows.map(row => (
            <div key={row.config.key} className="p-4 rounded-2xl border border-white/5 bg-white/[0.01]">
              <LevelBlock title={`${row.config.code} · ${row.config.label}`} people={row.people} />
            </div>
          ))}
        </div>
      </section>

      <div className="flex justify-center" aria-hidden="true">
        <div className="w-px h-8 bg-white/10" />
      </div>

      {/* Àrees */}
      <section className="space-y-3">
        <p className="text-[10px] font-black uppercase tracking-widest text-brand-primary">Àrees ({areaColumns.length})</p>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {areaColumns.map(col => (
            <div key={col.areaId} className={cn(
              "p-4 rounded-2xl border space-y-4",
              col.missingCoordination || col.missingDirection ? "border-amber-500/30 bg-amber-500/[0.03]" : "border-white/5 bg-white/[0.01]"
            )}>
              <p className="text-xs font-black text-white flex items-center gap-2">
                <Building2 size={14} className="text-brand-primary" /> {col.name}
                <span className="text-[10px] font-bold text-slate-500">· {col.total} persones</span>
              </p>
              <LevelBlock title="N3 · Direcció d'Àrea" people={col.directors}
                warning="Sense direcció activa: valida Gerència" />
              <LevelBlock title="N2 · Coordinació" people={col.coordinators}
                warning={col.directors.length > 0 ? 'Sense coordinació activa: valida la direcció' : 'Sense coordinació activa'} />
              <LevelBlock title="N1 · Sol·licitants" people={col.requesters} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
