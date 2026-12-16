// Let the browser service input and paint between chunks of city construction.
// A resolved promise alone only runs the microtask queue.
export const nextTask = () => globalThis.scheduler?.yield?.() ?? new Promise(resolve => setTimeout(resolve, 0));
