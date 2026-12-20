import { initialToastQueue, toastQueueReducer, type ToastQueueState } from "./Toast";

function add(state: ToastQueueState, id: number) {
    return toastQueueReducer(state, { type: "show", entry: { id, message: `Toast ${id}`, closing: false } });
}

const visibleIds = (state: ToastQueueState) => state.visible.map(entry => entry.id);
const queuedIds = (state: ToastQueueState) => state.queued.map(entry => entry.id);

test("stacks two toasts, waits through exit and cooldown, and advances in order", () => {
    let state = [1, 2, 3, 4].reduce(add, initialToastQueue);
    expect(visibleIds(state)).toEqual([1, 2]);
    expect(queuedIds(state)).toEqual([3, 4]);

    state = toastQueueReducer(state, { type: "dismiss", id: 1 });
    expect(state.visible[0].closing).toBe(true);
    expect(visibleIds(state)).toEqual([1, 2]);
    state = toastQueueReducer(state, { type: "finish", id: 1 });
    expect(state.cooldown).toBe(true);
    expect(visibleIds(state)).toEqual([2]);

    state = add(state, 5);
    expect(queuedIds(state)).toEqual([3, 4, 5]);
    state = toastQueueReducer(state, { type: "advance" });
    expect(visibleIds(state)).toEqual([2, 3]);
    expect(queuedIds(state)).toEqual([4, 5]);
});

test("staggered release fills two free slots one at a time and skips cancelled entries", () => {
    let state = [1, 2, 3, 4, 5].reduce(add, initialToastQueue);
    state = toastQueueReducer(state, { type: "dismiss", id: 3 });
    state = toastQueueReducer(state, { type: "finish", id: 2 });
    state = toastQueueReducer(state, { type: "finish", id: 1 });
    expect(visibleIds(state)).toEqual([]);
    state = toastQueueReducer(state, { type: "advance" });
    expect(visibleIds(state)).toEqual([4]);
    expect(state.cooldown).toBe(true);
    state = toastQueueReducer(state, { type: "advance" });
    expect(visibleIds(state)).toEqual([4, 5]);
    expect(state.cooldown).toBe(false);
    expect(queuedIds(state)).toEqual([]);
    expect(toastQueueReducer(state, { type: "reset" })).toEqual(initialToastQueue);
});
