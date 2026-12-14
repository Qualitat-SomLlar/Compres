// Proves de firestore.rules amb l'emulador de Firestore.
// Execució: npm run test:rules  (necessita Java 21+ al PATH o JAVA_HOME)
import { before, after, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField, collection, query, where, getDocs } from 'firebase/firestore';

let env: RulesTestEnvironment;

type Profile = { role: string; hierarchyLevel: number; areaId: string };

const PROFILES: Record<string, Profile> = {
  tecnic1: { role: 'tecnic', hierarchyLevel: 1, areaId: 'tics' },
  altre: { role: 'tecnic', hierarchyLevel: 1, areaId: 'tics' },
  coordTics: { role: 'coordinacio', hierarchyLevel: 2, areaId: 'tics' },
  coordSocial: { role: 'coordinacio', hierarchyLevel: 2, areaId: 'social' },
  dirTics: { role: 'direccio_area', hierarchyLevel: 3, areaId: 'tics' },
  finances: { role: 'finances', hierarchyLevel: 4, areaId: 'admin_finances' },
  compres: { role: 'admin_compres', hierarchyLevel: 5, areaId: 'admin_finances' },
  comptable: { role: 'comptabilitat', hierarchyLevel: 5, areaId: 'admin_finances' },
  gerencia: { role: 'gerencia', hierarchyLevel: 6, areaId: 'direccio_general' },
};

const asUser = (uid: string) =>
  env.authenticatedContext(uid, {
    email: `${uid.toLowerCase()}@somllar.cat`,
    firebase: { sign_in_provider: 'microsoft.com' },
  }).firestore();

const baseRequest = (status: string) => ({
  status,
  areaId: 'tics',
  createdByUserId: 'tecnic1',
  requestingTechnicianId: 'tecnic1',
  observations: '',
  updatedAt: 't0',
});

const seed = async (status: string) => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const [uid, p] of Object.entries(PROFILES)) {
      await setDoc(doc(db, 'users', uid), { ...p, email: `${uid.toLowerCase()}@somllar.cat`, active: true });
    }
    await setDoc(doc(db, 'purchaseRequests', 'r1'), baseRequest(status));
  });
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'som-llar-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

describe('accés corporatiu', () => {
  test('un compte no corporatiu no pot llegir sol·licituds', async () => {
    await seed('pendent_coordinacio');
    const gmail = env.authenticatedContext('x', {
      email: 'persona@gmail.com',
      firebase: { sign_in_provider: 'microsoft.com' },
    }).firestore();
    await assertFails(getDoc(doc(gmail, 'purchaseRequests', 'r1')));
  });

  test('un compte @somllar.cat amb proveïdor Google no pot llegir', async () => {
    await seed('pendent_coordinacio');
    const google = env.authenticatedContext('x', {
      email: 'persona@somllar.cat',
      firebase: { sign_in_provider: 'google.com' },
    }).firestore();
    await assertFails(getDoc(doc(google, 'purchaseRequests', 'r1')));
  });

  test('un usuari no autenticat no pot llegir', async () => {
    await seed('pendent_coordinacio');
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'purchaseRequests', 'r1')));
  });

  test('un compte corporatiu Microsoft pot llegir', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(getDoc(doc(asUser('altre'), 'purchaseRequests', 'r1')));
  });
});

describe('circuit d\'aprovació', () => {
  const approve = (uid: string, to: string, extra: Record<string, unknown> = {}) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { status: to, updatedAt: 't1', ...extra });

  test('coordinació de la mateixa àrea aprova', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(approve('coordTics', 'pendent_direccio', { coordinationApprovedAt: 't1' }));
  });

  test('coordinació d\'una altra àrea NO pot aprovar', async () => {
    await seed('pendent_coordinacio');
    await assertFails(approve('coordSocial', 'pendent_direccio', { coordinationApprovedAt: 't1' }));
  });

  test('no es pot saltar fases (coordinació → aprovada)', async () => {
    await seed('pendent_coordinacio');
    await assertFails(approve('coordTics', 'aprovada'));
  });

  test('coordinació no pot tocar camps d\'altres fases en aprovar', async () => {
    await seed('pendent_coordinacio');
    await assertFails(approve('coordTics', 'pendent_direccio', { finalAmount: 1 }));
  });

  test('coordinació no pot aprovar el pas de direcció', async () => {
    await seed('pendent_direccio');
    await assertFails(approve('coordTics', 'pendent_finances'));
    await assertSucceeds(approve('dirTics', 'pendent_finances', { areaDirectionApprovedAt: 't1' }));
  });

  test('un tècnic aliè no pot tramitar res', async () => {
    await seed('pendent_coordinacio');
    await assertFails(approve('altre', 'pendent_direccio'));
  });

  test('aprovació parcial: qui valida pot marcar articles com a no aprovats', async () => {
    await seed('pendent_coordinacio');
    await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'purchaseRequests', 'r1'), { estimatedAmount: 210 }));
    await assertSucceeds(approve('coordTics', 'pendent_direccio', {
      coordinationApprovedAt: 't1',
      items: [{ id: 'a', description: 'Auriculars', quantity: 3, unitPrice: 20, status: 'activa' },
              { id: 'b', description: 'Pantalla', quantity: 1, unitPrice: 150, status: 'rebutjada' }],
      estimatedAmount: 60,
      requiresThreeQuotes: false,
    }));
  });

  test('es pot retornar i rebutjar des de la fase pròpia', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(approve('coordTics', 'retornada', { lastReturnComment: 'falta info' }));
    await seed('pendent_coordinacio');
    await assertSucceeds(approve('coordTics', 'rebutjada', { rejectionComment: 'no' }));
  });
});

describe('enviament amb salt de nivells', () => {
  const submit = (uid: string, to: string) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { status: to, initialStatus: to, submittedAt: 't1', updatedAt: 't1' });
  const seedAs = async (status: string, creator: string) => {
    await seed(status);
    await env.withSecurityRulesDisabled(ctx =>
      updateDoc(doc(ctx.firestore(), 'purchaseRequests', 'r1'), { createdByUserId: creator, requestingTechnicianId: creator }));
  };

  test('una coordinació reenvia la seva sol·licitud directament a direcció', async () => {
    await seedAs('retornada', 'coordTics');
    await assertSucceeds(submit('coordTics', 'pendent_direccio'));
  });
  test('una coordinació no es pot saltar també direcció', async () => {
    await seedAs('retornada', 'coordTics');
    await assertFails(submit('coordTics', 'pendent_finances'));
  });
  test('un tècnic sol·licitant reenvia sempre a coordinació', async () => {
    await seedAs('retornada', 'tecnic1');
    await assertFails(submit('tecnic1', 'pendent_direccio'));
    await assertSucceeds(submit('tecnic1', 'pendent_coordinacio'));
  });
});

describe('expedients reals (amb molts camps)', () => {
  // Els rebuigs poden esgotar el límit de 1.000 expressions a l'emulador; el que no pot passar
  // és que una acció permesa el superi amb un document de mida real.
  const big = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`camp${i}`, `valor ${i}`]));
  const seedBig = async (status: string, extra: Record<string, unknown> = {}) => {
    await seed(status);
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'centers', 'c1'), { name: 'Centre', responsibleEmails: ['altre@somllar.cat'] });
      await updateDoc(doc(db, 'purchaseRequests', 'r1'), { ...big, destinationCenterId: 'c1', ...extra });
    });
  };
  const update = (uid: string, data: Record<string, unknown>) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { updatedAt: 't1', ...data });

  test('aprovació de coordinació', async () => {
    await seedBig('pendent_coordinacio');
    await assertSucceeds(update('coordTics', { status: 'pendent_direccio', coordinationApprovedAt: 't1' }));
  });
  test('reenviament amb salt de nivell (coordinació)', async () => {
    await seedBig('retornada', { createdByUserId: 'coordTics', requestingTechnicianId: 'coordTics' });
    await assertSucceeds(update('coordTics', { status: 'pendent_direccio', initialStatus: 'pendent_direccio' }));
  });
  test('recepció pel responsable del centre', async () => {
    await seedBig('comanda_emesa');
    await assertSucceeds(update('altre', { status: 'rebuda', receivedAt: 't1' }));
  });
  test('aprovació parcial amb articles (expedient gran)', async () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ id: 'i' + i, description: 'Article ' + i, quantity: 2, unitPrice: 10, status: 'activa' }));
    await seedBig('pendent_coordinacio', { items, estimatedAmount: 160, observations: 'historial previ' });
    await assertSucceeds(update('coordTics', {
      status: 'pendent_direccio', coordinationApprovedAt: 't1', coordinationApprovedBy: 'C', coordinationApproverRole: 'coordinacio',
      items: items.map((it, i) => (i === 0 ? { ...it, status: 'rebutjada' } : it)), estimatedAmount: 140, requiresThreeQuotes: false,
      observations: 'historial previ\n\n[comentari]',
    }));
  });
  test('retorn amb esborrat de signatures (expedient gran)', async () => {
    await seedBig('pendent_finances', { coordinationApprovedAt: 't0', areaDirectionApprovedAt: 't0', observations: 'h' });
    await assertSucceeds(update('finances', {
      status: 'retornada', lastReturnComment: 'x', lastReturnedBy: 'F', lastReturnedRole: 'finances', lastReturnedAt: 't1',
      coordinationApprovedAt: deleteField(), areaDirectionApprovedAt: deleteField(), observations: 'h\n\nx',
    }));
  });
  test('tancament per Comptabilitat', async () => {
    await seedBig('rebuda');
    await assertSucceeds(update('comptable', { status: 'tancada', closedAt: 't1' }));
  });
});

describe('emetre comanda (aprovada → comanda_emesa)', () => {
  const emit = (uid: string) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { status: 'comanda_emesa', supplierName: 'P', finalAmount: 10, orderIssuedAt: 't1', updatedAt: 't1' });

  test('Finances pot emetre', async () => {
    await seed('aprovada');
    await assertSucceeds(emit('finances'));
  });
  test('Admin Compres pot emetre (supervisió)', async () => {
    await seed('aprovada');
    await assertSucceeds(emit('compres'));
  });
  test('Comptabilitat NO pot emetre', async () => {
    await seed('aprovada');
    await assertFails(emit('comptable'));
  });
  test('el sol·licitant NO pot emetre', async () => {
    await seed('aprovada');
    await assertFails(emit('tecnic1'));
  });
});

describe('recepció (comanda_emesa → rebuda)', () => {
  const receive = (uid: string) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { status: 'rebuda', receivedAt: 't1', updatedAt: 't1' });
  const seedWithCenter = async () => {
    await seed('comanda_emesa');
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'centers', 'c1'), { name: 'Centre', responsibleEmails: ['altre@somllar.cat'] });
      await updateDoc(doc(db, 'purchaseRequests', 'r1'), { destinationCenterId: 'c1' });
    });
  };

  test('el responsable del centre confirma la recepció', async () => {
    await seedWithCenter();
    await assertSucceeds(receive('altre'));
  });
  test('el sol·licitant ja no la confirma', async () => {
    await seedWithCenter();
    await assertFails(receive('tecnic1'));
  });
  test('sense centre de destí, només N4 o superior', async () => {
    await seed('comanda_emesa');
    await assertFails(receive('altre'));
    await assertSucceeds(receive('finances'));
  });
});

describe('pressupostos (quotes)', () => {
  const quote = (extra: Record<string, unknown> = {}) => ({ requestId: 'r1', supplierName: 'P', amount: 10, isSelected: false, ...extra });
  const seedQuote = () =>
    env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'quotes', 'q1'), quote()));

  test('el sol·licitant crea un pressupost mentre la coordinació no ha aprovat', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(setDoc(doc(asUser('tecnic1'), 'quotes', 'q1'), quote()));
  });
  test('un tècnic aliè no pot crear pressupostos', async () => {
    await seed('pendent_coordinacio');
    await assertFails(setDoc(doc(asUser('altre'), 'quotes', 'q1'), quote()));
  });
  test('el sol·licitant ja no pot afegir-ne un cop passat a direcció', async () => {
    await seed('pendent_direccio');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'quotes', 'q1'), quote()));
  });
  test('qui aprova la fase pot adjudicar (isSelected), però no canviar l\'import', async () => {
    await seed('pendent_coordinacio');
    await seedQuote();
    await assertSucceeds(updateDoc(doc(asUser('coordTics'), 'quotes', 'q1'), { isSelected: true }));
    await assertFails(updateDoc(doc(asUser('coordTics'), 'quotes', 'q1'), { amount: 1 }));
  });
  test('coordinació d\'una altra àrea no pot adjudicar', async () => {
    await seed('pendent_coordinacio');
    await seedQuote();
    await assertFails(updateDoc(doc(asUser('coordSocial'), 'quotes', 'q1'), { isSelected: true }));
  });
});

describe('creació de sol·licituds', () => {
  const create = (uid: string, data: Record<string, unknown>) =>
    setDoc(doc(asUser(uid), 'purchaseRequests', 'nova'), data);

  const own = (uid: string, status: string) => ({ ...baseRequest(status), createdByUserId: uid });

  test('un tècnic no pot crear sol·licituds', async () => {
    await seed('esborrany');
    await assertFails(create('tecnic1', own('tecnic1', 'pendent_coordinacio')));
    await assertFails(create('tecnic1', own('tecnic1', 'esborrany')));
  });
  test('una coordinació crea a nom propi i entra directament a direcció', async () => {
    await seed('esborrany');
    await assertSucceeds(create('coordTics', own('coordTics', 'pendent_direccio')));
  });
  test('no es pot crear a nom d\'un altre', async () => {
    await seed('esborrany');
    await assertFails(create('coordTics', own('tecnic1', 'pendent_direccio')));
  });
  test('una coordinació no la pot crear ja aprovada ni amb camps d\'aprovació', async () => {
    await seed('esborrany');
    await assertFails(create('coordTics', own('coordTics', 'aprovada')));
    await assertFails(create('coordTics', { ...own('coordTics', 'pendent_direccio'), coordinationApprovedAt: 't' }));
  });
  test('es pot crear amb articles i import estimat', async () => {
    await seed('esborrany');
    await assertSucceeds(create('coordTics', {
      ...own('coordTics', 'pendent_direccio'),
      items: [{ id: 'a', description: 'Auriculars', quantity: 3, unitPrice: 20, status: 'activa' }],
      estimatedAmount: 60,
    }));
  });
  test('en nom d\'una direcció d\'àrea de la mateixa àrea, entra a Finances', async () => {
    await seed('esborrany');
    await assertSucceeds(create('coordSocial', { ...own('coordSocial', 'pendent_finances'), requestingTechnicianId: 'dirTics' }));
    await assertFails(create('coordSocial', { ...own('coordSocial', 'pendent_finances'), requestingTechnicianId: 'tecnic1' }));
  });
  test('Finances la pot crear directament aprovada', async () => {
    await seed('esborrany');
    await assertSucceeds(create('finances', { ...own('finances', 'aprovada'), areaId: 'tics' }));
  });
});

describe('perfils d\'usuari', () => {
  test('alta pròpia com a tècnic sense privilegis', async () => {
    await assertSucceeds(
      setDoc(doc(asUser('nou'), 'users', 'nou'), { email: 'nou@somllar.cat', role: 'tecnic', hierarchyLevel: 1, active: true })
    );
  });
  test('no es pot donar d\'alta com a superadmin', async () => {
    await assertFails(
      setDoc(doc(asUser('nou'), 'users', 'nou'), { email: 'nou@somllar.cat', role: 'superadmin', hierarchyLevel: 99, active: true })
    );
  });
  test('no es pot canviar el propi rol ni nivell', async () => {
    await seed('esborrany');
    await assertFails(updateDoc(doc(asUser('tecnic1'), 'users', 'tecnic1'), { role: 'finances' }));
    await assertFails(updateDoc(doc(asUser('tecnic1'), 'users', 'tecnic1'), { hierarchyLevel: 4 }));
  });
  test('sí es poden editar camps no protegits del propi perfil', async () => {
    await seed('esborrany');
    await assertSucceeds(updateDoc(doc(asUser('tecnic1'), 'users', 'tecnic1'), { notificationsEnabled: false }));
  });
});

describe('dades mestres', () => {
  test('només administradors escriuen proveïdors', async () => {
    await seed('esborrany');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'suppliers', 's1'), { name: 'X' }));
    await assertSucceeds(setDoc(doc(asUser('finances'), 'suppliers', 's1'), { name: 'X' }));
  });
  test('els logs d\'auditoria no es poden crear ni modificar des del client', async () => {
    await seed('esborrany');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'auditLogs', 'l1'), { action: 'x' }));
    await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'auditLogs', 'l1'), { action: 'x' }));
    await assertFails(updateDoc(doc(asUser('finances'), 'auditLogs', 'l1'), { action: 'y' }));
  });
});

describe('comentaris dels expedients', () => {
  const comment = (userId: string, extra: Record<string, unknown> = {}) => ({
    requestId: 'r1', userId, userName: 'Nom', userRole: 'tecnic', text: 'Dubte sobre el pressupost', createdAt: 't1', ...extra,
  });

  test('qualsevol usuari corporatiu comenta a nom propi', async () => {
    await seed('pendent_direccio');
    await assertSucceeds(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c1'), comment('tecnic1')));
    await assertSucceeds(getDoc(doc(asUser('altre'), 'requestComments', 'c1')));
  });
  test('no es pot comentar a nom d\'un altre ni en un expedient inexistent', async () => {
    await seed('pendent_direccio');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c1'), comment('altre')));
    await assertFails(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c2'), comment('tecnic1', { requestId: 'no-existeix' })));
  });
  test('el text no pot ser buit ni massa llarg, ni portar camps extra', async () => {
    await seed('pendent_direccio');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c1'), comment('tecnic1', { text: '' })));
    await assertFails(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c2'), comment('tecnic1', { text: 'x'.repeat(2001) })));
    await assertFails(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c3'), comment('tecnic1', { pinned: true })));
  });
  test('només l\'autor l\'esborra i ningú no l\'edita', async () => {
    await seed('pendent_direccio');
    await assertSucceeds(setDoc(doc(asUser('tecnic1'), 'requestComments', 'c1'), comment('tecnic1')));
    await assertFails(updateDoc(doc(asUser('tecnic1'), 'requestComments', 'c1'), { text: 'canviat' }));
    await assertFails(deleteDoc(doc(asUser('finances'), 'requestComments', 'c1')));
    await assertSucceeds(deleteDoc(doc(asUser('tecnic1'), 'requestComments', 'c1')));
  });
});

describe('recepció parcial', () => {
  const items = [{ id: 'a', description: 'Auriculars', quantity: 3, unitPrice: 20, status: 'activa', receivedQuantity: 2 }];
  const receive = (uid: string, extra: Record<string, unknown> = {}) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { items, partiallyReceivedAt: 't1', updatedAt: 't1', ...extra });

  test('qui confirma la recepció pot registrar una entrega parcial sense canviar d\'estat', async () => {
    await seed('comanda_emesa');
    await assertSucceeds(receive('finances'));
  });
  test('un tècnic aliè no pot registrar entregues', async () => {
    await seed('comanda_emesa');
    await assertFails(receive('altre'));
  });
  test('una entrega parcial no pot tocar altres camps', async () => {
    await seed('comanda_emesa');
    await assertFails(receive('finances', { finalAmount: 1 }));
  });
  test('fora de la fase de comanda emesa no es poden registrar entregues', async () => {
    await seed('aprovada');
    await assertFails(receive('altre'));
  });
});

describe('registre de correus', () => {
  const entry = (uid: string, extra: Record<string, unknown> = {}) => ({
    to: 'algu@somllar.cat', subject: 'Assumpte', type: 'status_update', eventKey: 'compra_rebuda',
    requestId: 'r1', requestCode: 'PR-2026-001', status: 'enviat', createdAt: 't1', triggeredByUserId: uid, ...extra,
  });
  const write = (uid: string, data: Record<string, unknown>) => setDoc(doc(asUser(uid), 'emailLogs', 'e1'), data);

  test('qui provoca l\'enviament en crea el registre a nom propi', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(write('coordTics', entry('coordTics')));
  });
  test('no es pot crear a nom d\'un altre ni amb camps extra', async () => {
    await seed('pendent_coordinacio');
    await assertFails(write('coordTics', entry('tecnic1')));
    await assertFails(write('coordTics', entry('coordTics', { htmlBody: '<p>' })));
    await assertFails(write('coordTics', entry('coordTics', { status: 'llegit' })));
  });
  test('només superadmin el pot llegir', async () => {
    await seed('pendent_coordinacio');
    await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'emailLogs', 'e1'), entry('coordTics')));
    await assertFails(getDoc(doc(asUser('coordTics'), 'emailLogs', 'e1')));
    await assertFails(getDoc(doc(asUser('finances'), 'emailLogs', 'e1')));
  });
});

// ---------------------------------------------------------------------------
// Revisió de seguretat (2026-12): escalada de rols, comptes inactius, cobertura i dades personals
// ---------------------------------------------------------------------------
const setProfile = (uid: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'users', uid), data));
const setRequest = (data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'purchaseRequests', 'r1'), data));

describe('gestió de persones usuàries (sense escalada de rols)', () => {
  test('Finances i Comptabilitat no es poden fer superadmin', async () => {
    await seed('pendent_coordinacio');
    await assertFails(updateDoc(doc(asUser('finances'), 'users', 'finances'), { role: 'superadmin' }));
    await assertFails(updateDoc(doc(asUser('comptable'), 'users', 'comptable'), { hierarchyLevel: 99 }));
  });
  test('Compres dona d\'alta i edita persones de nivell igual o inferior', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(setDoc(doc(asUser('compres'), 'users', 'nova@somllar.cat'),
      { email: 'nova@somllar.cat', role: 'coordinacio', hierarchyLevel: 2, areaId: 'tics', active: true }));
    await assertSucceeds(updateDoc(doc(asUser('compres'), 'users', 'tecnic1'), { role: 'coordinacio', hierarchyLevel: 2 }));
  });
  test('Compres no pot donar rols superiors al seu ni de superadministració', async () => {
    await seed('pendent_coordinacio');
    await assertFails(setDoc(doc(asUser('compres'), 'users', 'x@somllar.cat'),
      { email: 'x@somllar.cat', role: 'superadmin', hierarchyLevel: 99, active: true }));
    await assertFails(updateDoc(doc(asUser('compres'), 'users', 'tecnic1'), { role: 'gerencia', hierarchyLevel: 6 }));
    await assertFails(updateDoc(doc(asUser('compres'), 'users', 'gerencia'), { areaId: 'tics' }));
  });
  test('ningú canvia el seu propi rol, nivell o estat', async () => {
    await seed('pendent_coordinacio');
    await assertFails(updateDoc(doc(asUser('compres'), 'users', 'compres'), { hierarchyLevel: 4 }));
    await assertFails(updateDoc(doc(asUser('gerencia'), 'users', 'gerencia'), { active: false }));
  });
});

describe('comptes desactivats', () => {
  test('una persona desactivada no llegeix ni aprova', async () => {
    await seed('pendent_coordinacio');
    await setProfile('coordTics', { active: false });
    await assertFails(getDoc(doc(asUser('coordTics'), 'purchaseRequests', 'r1')));
    await assertFails(updateDoc(doc(asUser('coordTics'), 'purchaseRequests', 'r1'),
      { status: 'pendent_direccio', coordinationApprovedAt: 't1', updatedAt: 't1' }));
  });
});

describe('cobertura i sol·licitant', () => {
  const update = (uid: string, data: Record<string, unknown>) =>
    updateDoc(doc(asUser(uid), 'purchaseRequests', 'r1'), { updatedAt: 't1', ...data });

  test('la direcció de l\'àrea pot validar el pas de coordinació', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(update('dirTics', { status: 'pendent_direccio', coordinationApprovedAt: 't1' }));
  });
  test('posar Finances com a sol·licitant no salta l\'aprovació de Finances', async () => {
    await seed('pendent_coordinacio');
    const base = { areaId: 'tics', createdByUserId: 'coordTics', requestingTechnicianId: 'finances', updatedAt: 't0' };
    await assertFails(setDoc(doc(asUser('coordTics'), 'purchaseRequests', 'r2'), { ...base, status: 'aprovada' }));
    await assertSucceeds(setDoc(doc(asUser('coordTics'), 'purchaseRequests', 'r3'), { ...base, status: 'pendent_finances' }));
  });
  test('un cop emesa la comanda, el centre no la pot retornar; la supervisió sí', async () => {
    await seed('comanda_emesa');
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'centers', 'c1'), { name: 'Centre', responsibleEmails: ['altre@somllar.cat'] });
    });
    await setRequest({ destinationCenterId: 'c1' });
    await assertFails(update('altre', { status: 'retornada', lastReturnComment: 'x' }));
    await assertSucceeds(update('compres', { status: 'retornada', lastReturnComment: 'x' }));
  });
  test('en retornar s\'esborren les signatures anteriors', async () => {
    await seed('pendent_direccio');
    await setRequest({ coordinationApprovedAt: 't0', coordinationApprovedBy: 'C' });
    await assertSucceeds(update('dirTics', {
      status: 'retornada', lastReturnComment: 'x', coordinationApprovedAt: deleteField(), coordinationApprovedBy: deleteField(),
    }));
  });
  test('qui aprova no pot encarir la compra', async () => {
    await seed('pendent_coordinacio');
    await setRequest({ estimatedAmount: 100, requiresThreeQuotes: false });
    await assertFails(update('coordTics', { status: 'pendent_direccio', coordinationApprovedAt: 't1', estimatedAmount: 9000 }));
  });
  test('l\'historial d\'observacions no es pot esborrar', async () => {
    await seed('pendent_coordinacio');
    await setRequest({ observations: 'historial llarg' });
    await assertFails(update('coordTics', { status: 'pendent_direccio', coordinationApprovedAt: 't1', observations: '' }));
  });
});

describe('edició d\'esborranys i sol·licituds retornades', () => {
  test('el sol·licitant edita les dades; ningú més', async () => {
    await seed('retornada');
    await assertSucceeds(updateDoc(doc(asUser('tecnic1'), 'purchaseRequests', 'r1'),
      { itemDescription: 'Nova descripció', estimatedAmount: 50, updatedAt: 't1' }));
    await assertFails(updateDoc(doc(asUser('altre'), 'purchaseRequests', 'r1'), { itemDescription: 'x', updatedAt: 't1' }));
  });
  test('en editar no es poden fixar signatures ni canviar l\'estat', async () => {
    await seed('esborrany');
    await assertFails(updateDoc(doc(asUser('tecnic1'), 'purchaseRequests', 'r1'), { financeApprovedAt: 't1', updatedAt: 't1' }));
  });
});

describe('adjunts: només les persones implicades', () => {
  const seedAttachment = () => env.withSecurityRulesDisabled(ctx =>
    setDoc(doc(ctx.firestore(), 'attachments', 'a1'), { purchaseRequestId: 'r1', fileName: 'f.pdf', uploadedByUserId: 'tecnic1' }));

  test('el sol·licitant i la coordinació de l\'àrea els veuen; una persona aliena no', async () => {
    await seed('pendent_coordinacio');
    await seedAttachment();
    await assertSucceeds(getDoc(doc(asUser('tecnic1'), 'attachments', 'a1')));
    await assertSucceeds(getDoc(doc(asUser('coordTics'), 'attachments', 'a1')));
    await assertFails(getDoc(doc(asUser('altre'), 'attachments', 'a1')));
    await assertFails(getDoc(doc(asUser('coordSocial'), 'attachments', 'a1')));
  });
  test('la consulta per expedient funciona per a qui hi està implicat', async () => {
    await seed('pendent_coordinacio');
    await seedAttachment();
    await assertSucceeds(getDocs(query(collection(asUser('tecnic1'), 'attachments'), where('purchaseRequestId', '==', 'r1'))));
    await assertFails(getDocs(query(collection(asUser('altre'), 'attachments'), where('purchaseRequestId', '==', 'r1'))));
  });
  test('no s\'adjunten documents a expedients tancats', async () => {
    await seed('tancada');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'attachments', 'a2'), { purchaseRequestId: 'r1', uploadedByUserId: 'tecnic1' }));
  });
});

describe('comptador de codis', () => {
  const ref = (uid: string) => doc(asUser(uid), 'counters', 'purchaseRequests-2026');
  test('només puja d\'un en un i només qui pot crear sol·licituds', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(setDoc(ref('coordTics'), { value: 5, updatedAt: 't' }));
    await assertFails(updateDoc(ref('coordTics'), { value: 7, updatedAt: 't' }));
    await assertSucceeds(updateDoc(ref('coordTics'), { value: 6, updatedAt: 't' }));
    await assertFails(updateDoc(ref('tecnic1'), { value: 7, updatedAt: 't' }));
  });
});

describe('notificacions i registre d\'activitat', () => {
  test('una notificació només es marca com a llegida', async () => {
    await seed('pendent_coordinacio');
    await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'notifications', 'n1'),
      { userId: 'tecnic1', title: 't', message: 'm', type: 'info', read: false, createdAt: 't' }));
    await assertSucceeds(updateDoc(doc(asUser('tecnic1'), 'notifications', 'n1'), { read: true }));
    await assertFails(updateDoc(doc(asUser('tecnic1'), 'notifications', 'n1'), { userId: 'altre' }));
  });
  test('no es pot registrar activitat amb el correu d\'una altra persona', async () => {
    await seed('pendent_coordinacio');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'activityLogs', 'l1'),
      { userId: 'tecnic1', userEmail: 'gerencia@somllar.cat', userName: 'Gerència', type: 'x', createdAt: 't' }));
    await assertSucceeds(setDoc(doc(asUser('tecnic1'), 'activityLogs', 'l2'),
      { userId: 'tecnic1', userEmail: 'tecnic1@somllar.cat', userName: 'Tècnic', type: 'x', createdAt: 't' }));
  });
});

describe('valoracions de proveïdors i recordatoris', () => {
  const evaluation = (extra: Record<string, unknown> = {}) => ({
    supplierId: 's1', supplierName: 'P', requestId: 'r1', requestCode: 'PR-1', punctuality: 4, quality: 5,
    incident: false, comment: '', userId: 'tecnic1', userName: 'T', createdAt: 't', ...extra,
  });
  test('qui hi està implicat valora el proveïdor en rebre; ningú no la modifica', async () => {
    await seed('rebuda');
    await assertSucceeds(setDoc(doc(asUser('tecnic1'), 'supplierEvaluations', 'e1'), evaluation()));
    await assertFails(updateDoc(doc(asUser('tecnic1'), 'supplierEvaluations', 'e1'), { quality: 1 }));
  });
  test('puntuacions fora de rang, a nom d\'altri o abans de la comanda no', async () => {
    await seed('rebuda');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'supplierEvaluations', 'e2'), evaluation({ quality: 9 })));
    await assertFails(setDoc(doc(asUser('tecnic1'), 'supplierEvaluations', 'e3'), evaluation({ userId: 'altre' })));
    await assertFails(setDoc(doc(asUser('altre'), 'supplierEvaluations', 'e4'), evaluation({ userId: 'altre' })));
    await seed('pendent_coordinacio');
    await assertFails(setDoc(doc(asUser('tecnic1'), 'supplierEvaluations', 'e5'), evaluation()));
  });
  test('qui hi està implicat pot marcar el recordatori sense tocar res més', async () => {
    await seed('pendent_coordinacio');
    await assertSucceeds(updateDoc(doc(asUser('coordTics'), 'purchaseRequests', 'r1'), { lastReminderAt: 't9' }));
    await assertFails(updateDoc(doc(asUser('altre'), 'purchaseRequests', 'r1'), { lastReminderAt: 't9' }));
  });
});
