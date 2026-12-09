import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Project } from '../domain/project.ts'
import { defaultThreadLibrary, type Thread } from '../domain/threadLibrary.ts'

export interface ProjectSummary {
  id: string
  name: string
  createdAt: string
}

interface StorageSchema extends DBSchema {
  projects: { key: string; value: Project }
  library: { key: string; value: { id: string; threads: Thread[] } }
}

const databaseName = 'color-string-art'
const libraryRecordId = 'library'

let databasePromise: Promise<IDBPDatabase<StorageSchema>> | undefined

const openDatabase = (): Promise<IDBPDatabase<StorageSchema>> => {
  databasePromise ??= openDB<StorageSchema>(databaseName, 1, {
    upgrade(database) {
      database.createObjectStore('projects', { keyPath: 'id' })
      database.createObjectStore('library', { keyPath: 'id' })
    },
  })
  return databasePromise
}

const saveProject = async (project: Project): Promise<void> => {
  const database = await openDatabase()
  await database.put('projects', project)
}

const loadProject = async (id: string): Promise<Project | undefined> => {
  const database = await openDatabase()
  return database.get('projects', id)
}

const listProjects = async (): Promise<ProjectSummary[]> => {
  const database = await openDatabase()
  const projects = await database.getAll('projects')
  return projects
    .map(({ id, name, createdAt }) => ({ id, name, createdAt }))
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt))
}

const saveLibrary = async (threads: Thread[]): Promise<void> => {
  const database = await openDatabase()
  await database.put('library', { id: libraryRecordId, threads })
}

const loadLibrary = async (): Promise<Thread[]> => {
  const database = await openDatabase()
  const record = await database.get('library', libraryRecordId)
  return record?.threads ?? defaultThreadLibrary
}

export const storage = { saveProject, loadProject, listProjects, saveLibrary, loadLibrary }
