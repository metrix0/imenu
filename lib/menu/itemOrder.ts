export type ItemOrderChange = { id: string; category_id: string; position: number };
export type ItemDropTarget = { categoryId: string; itemId: string | null; after: boolean };
type OrderedItem = { id: string; category_id: string; position?: number };

// Use complete category lists, not the filtered or progressively rendered rows.
export function planItemMove(items: readonly OrderedItem[], id: string, target: ItemDropTarget): ItemOrderChange[] {
    const moved = items.find(item => item.id === id);
    if (!moved || target.itemId === id) return [];
    const sorted = (categoryId: string) => items.filter(item => item.category_id === categoryId)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const source = sorted(moved.category_id);
    const destination = (moved.category_id === target.categoryId ? source : sorted(target.categoryId))
        .filter(item => item.id !== id);
    const targetIndex = target.itemId === null ? destination.length : destination.findIndex(item => item.id === target.itemId);
    if (targetIndex < 0) return [];
    destination.splice(targetIndex + (target.itemId && target.after ? 1 : 0), 0, moved);
    const groups = [{ categoryId: target.categoryId, items: destination }];
    if (moved.category_id !== target.categoryId) {
        groups.push({ categoryId: moved.category_id, items: source.filter(item => item.id !== id) });
    } else if (source.every((item, index) => item.id === destination[index]?.id)) return [];
    return groups.flatMap(group => group.items.flatMap((item, position) =>
        item.category_id !== group.categoryId || item.position !== position
            ? [{ id: item.id, category_id: group.categoryId, position }] : []
    ));
}
