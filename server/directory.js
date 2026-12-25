// Page and owner indexes contain only IDs. The operations transaction commits
// membership changes together with the pending contact writes. Splitting large
// lists by ID prefix limits how much an individual reassignment must rewrite.
const prefix = (page, owner) =>
  'scope:v1:' + JSON.stringify([page, owner]) + ':'
const keysFor = (l) =>
  l
    ? [
        prefix(l.page, null) + l.id[0],
        ...(l.owner ? [prefix(l.page, l.owner) + l.id[0]] : []),
      ]
    : []

function fail() {
  throw Object.assign(
    new Error(
      'The contact access index is inconsistent. Check the operations backup.',
    ),
    { status: 503 },
  )
}

async function readGroups(db, counts, keys) {
  const groups = new Map()
  const rows = await db.many(keys.filter((k) => counts[k]))
  for (const { k, v } of rows) {
    let ids
    try {
      ids = JSON.parse(v)
    } catch {
      fail()
    }
    if (
      !Array.isArray(ids) ||
      ids.some((id) => typeof id !== 'string' || id[0] !== k.at(-1))
    )
      fail()
    groups.set(k, new Set(ids))
  }
  for (const k of keys) {
    if (!groups.has(k)) groups.set(k, new Set())
    if (groups.get(k).size !== (counts[k] ?? 0)) fail()
  }
  return groups
}
export async function visibleIds(db, counts, pages, owner = null) {
  const keys = pages.flatMap((page) =>
    Array.from('0123456789abcdef', (digit) => prefix(page, owner) + digit),
  )
  const groups = await readGroups(db, counts, keys)
  return [...groups.values()].flatMap((ids) => [...ids])
}
export async function updateDirectory(db, counts, leads, previous, rebuild) {
  const edits = new Map()
  function change(k, id, add) {
    if (!edits.has(k)) edits.set(k, [])
    edits.get(k).push({ id, add })
  }
  for (const l of leads) {
    const raw = !rebuild && previous.get(l.id)
    const before = keysFor(raw && JSON.parse(raw)),
      after = keysFor(l)
    for (const k of before) if (!after.includes(k)) change(k, l.id, false)
    for (const k of after) if (!before.includes(k)) change(k, l.id, true)
  }
  const groups = await readGroups(db, counts, [...edits.keys()])
  for (const [k, changes] of edits) {
    const ids = groups.get(k)
    for (const { id, add } of changes) {
      if (ids.has(id) === add) fail()
      if (add) ids.add(id)
      else ids.delete(id)
    }
    if (ids.size) {
      counts[k] = ids.size
      await db.put(k, JSON.stringify([...ids]))
    } else {
      delete counts[k]
      await db.remove(k)
    }
  }
}
