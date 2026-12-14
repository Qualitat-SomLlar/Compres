import { useEffect, useState } from 'react';

/**
 * Subscripcions de Firestore compartides entre components.
 * Diverses vistes (i diversos hooks dins d'una mateixa vista) fan servir les mateixes col·leccions:
 * així s'obre un sol onSnapshot per col·lecció, en lloc d'un per cada component que la demana.
 */
export interface SharedState<T> {
  data: T[];
  loading: boolean;
  error: string | null;
}

type Emit<T> = (patch: Partial<SharedState<T>>) => void;
type Start<T> = (emit: Emit<T>) => () => void;

interface Store<T> {
  state: SharedState<T>;
  listeners: Set<(state: SharedState<T>) => void>;
  stop?: () => void;
  stopTimer?: ReturnType<typeof setTimeout>;
}

// Temps que es manté oberta una subscripció sense components, per no reobrir-la en canviar de pantalla
const KEEP_ALIVE_MS = 60_000;
const stores = new Map<string, Store<any>>();

function getStore<T>(key: string): Store<T> {
  let store = stores.get(key) as Store<T> | undefined;
  if (!store) {
    store = { state: { data: [], loading: true, error: null }, listeners: new Set() };
    stores.set(key, store);
  }
  return store;
}

function subscribe<T>(key: string, start: Start<T>, listener: (state: SharedState<T>) => void): () => void {
  const store = getStore<T>(key);
  store.listeners.add(listener);
  if (store.stopTimer) {
    clearTimeout(store.stopTimer);
    store.stopTimer = undefined;
  }
  if (!store.stop) {
    store.stop = start(patch => {
      store.state = { ...store.state, ...patch };
      store.listeners.forEach(l => l(store.state));
    });
  }
  return () => {
    store.listeners.delete(listener);
    if (store.listeners.size === 0 && store.stop) {
      store.stopTimer = setTimeout(() => {
        if (store.listeners.size === 0 && store.stop) {
          store.stop();
          store.stop = undefined;
          store.state = { ...store.state, loading: true };
        }
      }, KEEP_ALIVE_MS);
    }
  };
}

/**
 * Hook per llegir una col·lecció compartida. `key` identifica la subscripció (p. ex. el nom de la
 * col·lecció i els filtres); `start` obre l'onSnapshot i retorna la funció per tancar-lo.
 * Si `key` és null no es subscriu a res.
 */
export function useSharedCollection<T>(key: string | null, start: Start<T>): SharedState<T> {
  const [state, setState] = useState<SharedState<T>>(() =>
    key ? getStore<T>(key).state : { data: [], loading: false, error: null }
  );

  useEffect(() => {
    if (!key) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    setState(getStore<T>(key).state);
    return subscribe<T>(key, start, setState);
    // `start` depèn només de `key`: no cal tornar a subscriure si canvia la funció
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}
