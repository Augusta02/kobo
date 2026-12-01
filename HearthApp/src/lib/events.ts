type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeToDataChanged(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
};
}

export function emitDataChanged() {
  listeners.forEach((listener) => listener());
}