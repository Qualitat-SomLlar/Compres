import * as XLSX from 'xlsx';

/**
 * Marcador inequívoc de la fila d'exemple de les plantilles.
 * La importació omet qualsevol fila que contingui aquest text en alguna cel·la.
 */
export const TEMPLATE_EXAMPLE_MARKER = '[EXEMPLE - ESBORRA AQUESTA FILA]';
/** Text inicial de la fila d'instruccions de les plantilles (també s'omet en importar). */
export const TEMPLATE_INSTRUCTION_MARKER = 'IMPORTANT: ESBORRA';

/** Capçaleres de cada plantilla. */
export const TEMPLATE_HEADERS: Record<string, string[]> = {
  supplier: ['Nom', 'NIF', 'Email', 'Telèfon', 'Persona de Contacte', 'Categoria', 'Adreça', 'Ciutat', 'Zona', 'Estat', 'Homologat', 'Observacions'],
  user: ['Nom', 'Cognoms', 'Email', 'Àrea', 'Rol Intern', 'Rol Flux', 'Actiu', 'Notificacions'],
  center: ['Nom', 'Codi', 'Tipus', 'Adreça', 'Ciutat', 'Àrea', 'Actiu'],
  analyticCode: ['Codi Analític', 'Descripció', 'Projecte', 'Àrea', 'Actiu'],
};

/** Columnes imprescindibles perquè la importació d'una entitat tingui sentit. */
export const REQUIRED_HEADERS: Record<string, string[]> = {
  supplier: ['Nom', 'NIF'],
  user: ['Nom', 'Email', 'Àrea', 'Rol Flux'],
  center: ['Nom', 'Codi'],
  analyticCode: ['Codi Analític', 'Descripció'],
};

export interface ParsedSheet {
  /** Capçaleres de la primera fila, retallades. */
  headers: string[];
  /** Files de dades (claus = capçaleres retallades). */
  rows: Record<string, unknown>[];
}

/** Escapa un camp per a CSV: entre cometes si conté separador, cometes o salts de línia. */
const escapeCsvField = (value: unknown, separator: string): string => {
  if (value === null || value === undefined) return '';
  const str = value instanceof Date ? value.toISOString() : String(value);
  if (str.includes(separator) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const importExportService = {
  /**
   * Genera i descarrega una plantilla Excel per a una entitat específica.
   */
  downloadTemplate(entityType: string) {
    const headers: string[] = TEMPLATE_HEADERS[entityType] || [];
    let example: string[] = [];
    const instruction: string[] = [`⚠️ ${TEMPLATE_INSTRUCTION_MARKER} AQUESTA FILA I LA FILA D'EXEMPLE. DESA EL FITXER EN FORMAT CSV (delimitat per comes o punt i coma) O XLSX PER A UNA IMPORTACIÓ CORRECTA.`];
    let fileName = '';

    switch (entityType) {
      case 'supplier':
        example = [TEMPLATE_EXAMPLE_MARKER, 'B00000000', 'contacte@proveidor.com', '930000000', 'Persona de contacte', 'Material d\'oficina', 'Carrer Exemple 1', 'Barcelona', 'Zona 1 (Barcelona)', 'homologat', 'Sí', ''];
        fileName = 'plantilla_proveidors.xlsx';
        break;
      case 'user':
        example = [TEMPLATE_EXAMPLE_MARKER, 'Cognoms', 'nom.cognoms@somllar.cat', 'social', 'Educació social', 'tecnic', 'Sí', 'Sí'];
        fileName = 'plantilla_usuaris.xlsx';
        break;
      case 'center':
        example = [TEMPLATE_EXAMPLE_MARKER, 'CRAE-01', 'CRAE', 'Carrer Major 1', 'Tarragona', 'social', 'Sí'];
        fileName = 'plantilla_centres.xlsx';
        break;
      case 'analyticCode':
        example = ['60200001', TEMPLATE_EXAMPLE_MARKER, 'PROJ-BASE', 'admin', 'Sí'];
        fileName = 'plantilla_codis_analitics.xlsx';
        break;
    }

    const ws = XLSX.utils.aoa_to_sheet([headers, example, instruction]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Plantilla');
    XLSX.writeFile(wb, fileName);
  },

  /**
   * Processa un fitxer Excel/CSV pujat i en retorna les capçaleres i les files.
   */
  async readFile(file: File): Promise<ParsedSheet> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          if (!worksheet) {
            resolve({ headers: [], rows: [] });
            return;
          }
          const headerRow = (XLSX.utils.sheet_to_json(worksheet, { header: 1, blankrows: false })[0] || []) as unknown[];
          const headers = headerRow.map(h => String(h ?? '').trim()).filter(Boolean);
          const rawRows = XLSX.utils.sheet_to_json(worksheet) as Record<string, unknown>[];
          // Retallem les claus per tolerar espais sobrers a les capçaleres
          const rows = rawRows.map(row => Object.fromEntries(
            Object.entries(row).map(([key, value]) => [key.trim(), value])
          ));
          resolve({ headers, rows });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  },

  /**
   * Processa un fitxer Excel pujat (només files).
   */
  async processFile(file: File): Promise<any[]> {
    const { rows } = await importExportService.readFile(file);
    return rows;
  },

  /**
   * Exporta dades a CSV en UTF-8 amb BOM i separador ";" perquè l'Excel
   * amb configuració regional catalana/espanyola l'obri correctament.
   */
  exportToCSV(data: any[], fileName: string) {
    const separator = ';';
    const headers: string[] = [];
    data.forEach(row => {
      Object.keys(row || {}).forEach(key => {
        if (!headers.includes(key)) headers.push(key);
      });
    });
    const lines = [
      headers.map(h => escapeCsvField(h, separator)).join(separator),
      ...data.map(row => headers.map(h => escapeCsvField(row?.[h], separator)).join(separator))
    ];
    const csv = '﻿' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', fileName.endsWith('.csv') ? fileName : `${fileName}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /**
   * Exporta dades a XLSX.
   */
  exportToExcel(data: any[], fileName: string) {
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Dades');
    XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
  }
};
