import { useState } from 'react';
import { Users, Upload, Download, AlertCircle, ShieldCheck, XCircle } from 'lucide-react';
import { useUsers } from '../../hooks/useUsers';
import { useAreas } from '../../hooks/useAreas';
import { useHierarchyLevels } from '../../hooks/useHierarchyLevels';
import toast from 'react-hot-toast';
import { cn } from '../../lib/utils';
import { normalizeAreaId } from '../../constants';
import { HierarchyLevel } from '../../types';
import {
  importExportService,
  REQUIRED_HEADERS,
  TEMPLATE_EXAMPLE_MARKER,
  TEMPLATE_INSTRUCTION_MARKER
} from '../../services/importExportService';
import { useCenters } from '../../hooks/useCenters';
import { useAnalyticCodes } from '../../hooks/useAnalyticCodes';
import { useSuppliers } from '../../hooks/useSuppliers';

interface FailedRow {
  row: number;
  reason: string;
}

interface ImportSummary {
  entityName: string;
  imported: number;
  skipped: number;
  failed: FailedRow[];
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_EMAIL_DOMAIN = '@somllar.cat';
// Límit del webhook de correu: 30 enviaments per minut
const WELCOME_EMAIL_DELAY_MS = 2100;

const YES_VALUES = ['sí', 'si', 'true', '1', 'x', 'yes'];
const NO_VALUES = ['no', 'false', '0', ''];

/** Converteix qualsevol valor de cel·la a text retallat (també números i booleans d'Excel). */
const cellText = (value: unknown): string => String(value ?? '').trim();

/**
 * Interpreta un valor Sí/No d'Excel o CSV sense cridar mai .toLowerCase() sobre un no-text.
 * Retorna undefined si el valor no es reconeix.
 */
const parseYesNo = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value;
  if (value === null || value === undefined) return false;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return undefined;
  }
  const str = String(value).trim().toLowerCase();
  if (YES_VALUES.includes(str)) return true;
  if (NO_VALUES.includes(str)) return false;
  return undefined;
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function ImportsManager() {
  const { users, addUser } = useUsers();
  const { suppliers, addSupplier } = useSuppliers();
  const { centers, addCenter } = useCenters();
  const { analyticCodes, addAnalyticCode } = useAnalyticCodes();
  const { getAreaName } = useAreas();
  const { getHierarchyRole } = useHierarchyLevels();
  const [isImporting, setIsImporting] = useState(false);
  const [sendWelcomeEmails, setSendWelcomeEmails] = useState(false);
  const [lastSummary, setLastSummary] = useState<ImportSummary | null>(null);

  const entities = [
    { id: 'supplier', name: 'Proveïdors', icon: <Users size={18} /> },
    { id: 'user', name: 'Usuaris', icon: <Users size={18} /> },
    { id: 'center', name: 'Centres de Destí', icon: <ShieldCheck size={18} /> },
    { id: 'analyticCode', name: 'Codis Analítics', icon: <ShieldCheck size={18} /> },
  ];

  const handleDownloadTemplate = (id: string) => {
    importExportService.downloadTemplate(id);
  };

  const handleImport = async (entityId: string, file: File) => {
    const entityName = entities.find(e => e.id === entityId)?.name || entityId;
    setIsImporting(true);
    setLastSummary(null);
    const loadingToast = toast.loading(`Processant importació de ${entityName}...`);

    try {
      const { headers, rows } = await importExportService.readFile(file);

      // 1. Validació de capçaleres abans d'escriure res
      const missingHeaders = (REQUIRED_HEADERS[entityId] || []).filter(h => !headers.includes(h));
      if (missingHeaders.length > 0) {
        toast.error(`Falten columnes obligatòries a la plantilla: ${missingHeaders.join(', ')}. Descarrega la plantilla de nou i respecta les capçaleres.`, { id: loadingToast, duration: 8000 });
        return;
      }

      const hasColumn = (key: string) => headers.includes(key);
      // Si la columna no existeix al fitxer, s'aplica el valor per defecte; si existeix, la cel·la buida és "No"
      const yesNo = (row: Record<string, unknown>, key: string, fallback: boolean): boolean => {
        if (!hasColumn(key)) return fallback;
        const parsed = parseYesNo(row[key]);
        if (parsed === undefined) {
          throw new Error(`Valor no reconegut a la columna «${key}» («${cellText(row[key])}»). Utilitza Sí o No.`);
        }
        return parsed;
      };

      let imported = 0;
      let skipped = 0;
      const failed: FailedRow[] = [];

      const existingSupplierKeys = new Set(suppliers.map(s => (s.nif || s.name || '').trim().toLowerCase()));
      const existingUserEmails = new Set(users.map(u => (u.email || '').trim().toLowerCase()).filter(Boolean));
      const existingCenterCodes = new Set(centers.map(c => cellText(c.code).toLowerCase()).filter(Boolean));
      const existingAnalyticCodes = new Set(analyticCodes.map(c => cellText(c.code).toLowerCase()).filter(Boolean));
      let welcomeEmailsSent = 0;
      let dataRowCount = 0;

      for (let index = 0; index < rows.length; index++) {
        const row = rows[index];
        // Fila 1 = capçaleres; la primera fila de dades és la 2
        const rowNumber = index + 2;
        const values = Object.values(row).map(v => cellText(v).toUpperCase());

        // Ometem la fila d'exemple i la d'instruccions de la plantilla
        if (values.some(v => v.includes(TEMPLATE_EXAMPLE_MARKER) || v.includes(TEMPLATE_INSTRUCTION_MARKER))) {
          continue;
        }
        // Files completament buides
        if (values.every(v => !v)) continue;
        dataRowCount++;

        const text = (key: string) => cellText(row[key]);

        try {
          if (entityId === 'user') {
            const email = text('Email').toLowerCase();
            const firstName = text('Nom');
            const lastName = text('Cognoms');
            if (!firstName) throw new Error('Falta el nom.');
            if (!email) throw new Error('Falta el correu electrònic.');
            if (!EMAIL_REGEX.test(email)) throw new Error(`El correu «${email}» no té un format vàlid.`);
            if (!email.endsWith(USER_EMAIL_DOMAIN)) throw new Error(`El correu ha d'acabar en ${USER_EMAIL_DOMAIN}.`);
            if (existingUserEmails.has(email)) {
              skipped++;
              continue;
            }

            const roleCfg = getHierarchyRole(text('Rol Flux') || 'tecnic');
            const rawArea = normalizeAreaId(text('Àrea') || 'social');
            const active = yesNo(row, 'Actiu', true);
            const notificationsEnabled = yesNo(row, 'Notificacions', true);

            if (sendWelcomeEmails && welcomeEmailsSent > 0) {
              // Enviament seqüencial i espaiat per no superar el límit del webhook
              await wait(WELCOME_EMAIL_DELAY_MS);
            }
            await addUser({
              name: `${firstName} ${lastName}`.trim(),
              firstName,
              lastName,
              email,
              areaId: rawArea,
              areaName: getAreaName(rawArea),
              role: roleCfg.key as any,
              hierarchyLevel: roleCfg.level as HierarchyLevel,
              active,
              notificationsEnabled
            }, { sendWelcomeEmail: sendWelcomeEmails });
            if (sendWelcomeEmails) welcomeEmailsSent++;
            existingUserEmails.add(email);
          } else if (entityId === 'supplier') {
            const rawStatus = text('Estat').toLowerCase();
            const validStatus = ['homologat', 'candidat', 'pendent_documentacio', 'en_revisio', 'bloquejat', 'baixa'].includes(rawStatus)
              ? rawStatus as any
              : yesNo(row, 'Homologat', true) ? 'homologat' : 'candidat';

            const name = text('Nom');
            const nif = text('NIF').toUpperCase().replace(/\s+/g, '');
            if (!name) throw new Error('Falta el nom del proveïdor.');
            const email = text('Email').toLowerCase();
            if (email && !EMAIL_REGEX.test(email)) throw new Error(`El correu «${email}» no té un format vàlid.`);

            // No dupliquem proveïdors que ja existeixen (per NIF o, si no en té, per nom)
            const supplierKey = (nif || name).toLowerCase();
            if (existingSupplierKeys.has(supplierKey)) {
              skipped++;
              continue;
            }

            // Firestore no accepta camps undefined: només desem els que tenen valor
            const address = [text('Adreça'), text('Ciutat')].filter(Boolean).join(', ');
            const contact = Object.fromEntries(Object.entries({
              email,
              phone: text('Telèfon'),
              contactPerson: text('Persona de Contacte'),
              address,
              zone: text('Zona'),
              notes: text('Observacions'),
            }).filter(([, value]) => value));

            const criticality = text('Criticitat').toLowerCase();
            await addSupplier({
              name,
              nif,
              category: text('Categoria') || 'Serveis Generals',
              status: validStatus,
              rating: parseInt(text('Puntuació'), 10) || 0,
              criticality: ['baixa', 'mitjana', 'alta'].includes(criticality) ? criticality as any : 'mitjana',
              documents: [],
              ...contact
            });
            existingSupplierKeys.add(supplierKey);
          } else if (entityId === 'center') {
            const name = text('Nom');
            const code = text('Codi');
            if (!name) throw new Error('Falta el nom del centre.');
            if (!code) throw new Error('Falta el codi del centre.');
            if (existingCenterCodes.has(code.toLowerCase())) {
              skipped++;
              continue;
            }
            await addCenter({
              name,
              code,
              type: text('Tipus'),
              address: text('Adreça'),
              city: text('Ciutat'),
              area: (text('Àrea') || 'social').toLowerCase(),
              active: yesNo(row, 'Actiu', true)
            });
            existingCenterCodes.add(code.toLowerCase());
          } else if (entityId === 'analyticCode') {
            const code = text('Codi Analític');
            if (!code) throw new Error('Falta el codi analític.');
            if (existingAnalyticCodes.has(code.toLowerCase())) {
              skipped++;
              continue;
            }
            await addAnalyticCode({
              code,
              description: text('Descripció'),
              projectId: text('Projecte'),
              area: (text('Àrea') || 'admin').toLowerCase(),
              active: yesNo(row, 'Actiu', true)
            });
            existingAnalyticCodes.add(code.toLowerCase());
          }
          imported++;
        } catch (err: any) {
          const reason = err?.message || 'Error desconegut';
          failed.push({ row: rowNumber, reason });
          console.error(`Error a la fila ${rowNumber}:`, row, err);
        }
      }

      if (dataRowCount === 0) {
        toast.error("No s'han trobat dades vàlides per importar (recorda esborrar la fila d'exemple).", { id: loadingToast });
        return;
      }

      setLastSummary({ entityName, imported, skipped, failed });
      if (failed.length > 0) {
        console.table(failed);
      }

      const summaryText = `${entityName}: ${imported} importats, ${skipped} omesos (duplicats o ja existents), ${failed.length} amb errors.`;
      if (failed.length > 0) {
        const preview = failed.slice(0, 3).map(f => `Fila ${f.row}: ${f.reason}`).join('\n');
        const more = failed.length > 3 ? `\n... i ${failed.length - 3} més (vegeu el detall a la pantalla).` : '';
        toast.error(`${summaryText}\n${preview}${more}`, { id: loadingToast, duration: 10000 });
      } else {
        toast.success(summaryText, { id: loadingToast, duration: 6000 });
      }
    } catch (err) {
      console.error('Error processant el fitxer d\'importació:', err);
      toast.error("Error en processar el fitxer. Assegura't que és un CSV o Excel vàlid.", { id: loadingToast });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="p-8 space-y-10">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="space-y-6">
          <div>
            <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em] mb-2">Importació Massiva i Plantilles</h3>
            <p className="text-xs text-slate-600 font-medium">Descarrega les plantilles, omple-les respectant la fila d'exemple, i <strong>guarda el fitxer resultant en format CSV (.csv)</strong> abans de pujar-lo per garantir una importació perfecta.</p>
          </div>

          <div className="space-y-3">
            {entities.map(entity => (
              <div key={entity.id} className="flex items-center justify-between p-4 bg-[#0b0f19] border border-white/5 rounded-2xl group hover:border-brand-primary/50 transition-all">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-white/5 rounded-xl text-slate-500 group-hover:text-brand-primary">
                    {entity.icon}
                  </div>
                  <span className="text-xs font-black uppercase tracking-widest text-slate-300">{entity.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleDownloadTemplate(entity.id)}
                    className="p-2 text-slate-500 hover:text-brand-primary transition-colors flex items-center gap-2"
                    title="Descarrega Plantilla"
                    disabled={isImporting}
                  >
                    <Download size={16} />
                    <span className="text-[9px] font-black uppercase tracking-tighter">Plantilla</span>
                  </button>
                  <label
                    className={cn(
                      "cursor-pointer p-2 bg-brand-primary/10 text-brand-primary hover:bg-brand-primary hover:text-white rounded-xl transition-all",
                      isImporting && "opacity-50 cursor-not-allowed"
                    )}
                    title={`Importa ${entity.name}`}
                  >
                    <Upload size={16} />
                    <input
                      type="file"
                      className="hidden"
                      accept=".csv,.xlsx,.xls"
                      disabled={isImporting}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleImport(entity.id, file);
                        e.target.value = ''; // Reset input
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          <label className="flex items-start gap-3 p-4 bg-white/[0.02] border border-white/5 rounded-2xl cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 accent-brand-primary"
              checked={sendWelcomeEmails}
              disabled={isImporting}
              onChange={(e) => setSendWelcomeEmails(e.target.checked)}
            />
            <span className="text-xs text-slate-400 leading-relaxed">
              <strong className="text-slate-300">Envia el correu de benvinguda a les persones usuàries importades.</strong>{' '}
              Desactivat per defecte: els correus s'envien d'un en un i espaiats (màxim 30 per minut), de manera que una importació gran pot trigar diversos minuts.
            </span>
          </label>

          {lastSummary && (
            <div className="p-4 bg-white/[0.02] border border-white/5 rounded-2xl space-y-3" role="status">
              <p className="text-xs font-black text-slate-300 uppercase tracking-widest">Resultat de la darrera importació · {lastSummary.entityName}</p>
              <p className="text-xs text-slate-400">
                <span className="text-emerald-400 font-bold">{lastSummary.imported} importats</span>
                {' · '}
                <span className="text-amber-400 font-bold">{lastSummary.skipped} omesos</span>
                {' · '}
                <span className={cn("font-bold", lastSummary.failed.length > 0 ? "text-red-400" : "text-slate-400")}>{lastSummary.failed.length} amb errors</span>
              </p>
              {lastSummary.failed.length > 0 && (
                <ul className="max-h-48 overflow-y-auto space-y-1.5">
                  {lastSummary.failed.map(f => (
                    <li key={f.row} className="flex gap-2 text-xs text-red-300">
                      <XCircle size={14} className="shrink-0 mt-0.5" />
                      <span><strong>Fila {f.row}:</strong> {f.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="p-8 bg-brand-primary/[0.02] border border-brand-primary/10 rounded-3xl space-y-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-brand-primary/10 rounded-xl text-brand-primary">
              <AlertCircle size={18} />
            </div>
            <h4 className="text-xs font-black text-white uppercase tracking-widest">Guia d'Importació</h4>
          </div>
          <ul className="space-y-4">
            <li className="flex gap-3 text-xs text-slate-400 leading-relaxed">
              <div className="shrink-0 w-5 h-5 bg-white/5 rounded-full flex items-center justify-center text-[10px] font-bold">1</div>
              <span>Descarrega la plantilla específica per a l'entitat que vols carregar.</span>
            </li>
            <li className="flex gap-3 text-xs text-slate-400 leading-relaxed">
              <div className="shrink-0 w-5 h-5 bg-white/5 rounded-full flex items-center justify-center text-[10px] font-bold">2</div>
              <span>Omple les files respectant les capçaleres i el format de cada columna. Per a les columnes Sí/No pots fer servir «Sí», «No», «1», «0» o «x».</span>
            </li>
            <li className="flex gap-3 text-xs text-slate-400 leading-relaxed">
              <div className="shrink-0 w-5 h-5 bg-white/5 rounded-full flex items-center justify-center text-[10px] font-bold">3</div>
              <span>Puja el fitxer. El sistema validarà les capçaleres i cada fila (els correus de les persones usuàries han d'acabar en {USER_EMAIL_DOMAIN}); les files duplicades o ja existents s'ometen.</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
