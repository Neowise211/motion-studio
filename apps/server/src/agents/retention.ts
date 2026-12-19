// Called only on the transition to a terminal state. Completion order can
// differ from creation order, and active entries never enter this queue.
export function retainFinished<T>(items: Map<string, T>) {
  const finished: string[] = [];
  return (id: string) => {
    finished.push(id);
    if (finished.length > 200) {
      const oldest = finished.shift();
      if (oldest !== undefined) items.delete(oldest);
    }
  };
}
