type Commit = {
  sha: string
  message: string
  pullRequest?: { mergeCommitOid?: string }
  notes: { title: string; text: string }[]
}

function repeats(merge: Commit, original: Commit) {
  return (
    merge.message === original.message &&
    merge.notes.every(({ title, text }) =>
      original.notes.some((note) => note.title === title && note.text === text)
    )
  )
}

// Release Please parses a conventional PR title in the merge message as a
// separate change. Match only the original commits from that same merge.
export function deduplicateMerges<T extends Commit>(commits: T[]) {
  const originals = new Map<string, Commit[]>()
  for (const commit of commits) {
    const merge = commit.pullRequest?.mergeCommitOid
    if (!merge || merge === commit.sha) continue
    const group = originals.get(merge) ?? []
    group.push(commit)
    originals.set(merge, group)
  }

  return commits.filter(
    (commit) => !originals.get(commit.sha)?.some((original) => repeats(commit, original))
  )
}
