export type IndexingStage = 'scan' | 'extract' | 'index' | 'done'

export type IndexingEvent =
  | { kind: 'start' }
  | { kind: 'progress'; done: number; stage: IndexingStage }
  | { kind: 'done'; total: number }
  | { kind: 'error'; message: string }
