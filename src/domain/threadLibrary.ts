import type { Thread } from '../engine/types.ts'

export type { Thread }

export const defaultThreadLibrary: Thread[] = [
  { id: 'weiss', name: 'White', hex: '#F5F5F2' },
  { id: 'schwarz', name: 'Black', hex: '#151515' },
  { id: 'dunkelgrau', name: 'Dark gray', hex: '#4A4A4A' },
  { id: 'hellgrau', name: 'Light gray', hex: '#A8A8A8' },
  { id: 'gelb', name: 'Yellow', hex: '#F7D200' },
  { id: 'goldgelb', name: 'Golden yellow', hex: '#F2B200' },
  { id: 'orange', name: 'Orange', hex: '#F07800' },
  { id: 'rot', name: 'Red', hex: '#C8102E' },
  { id: 'bordeaux', name: 'Burgundy', hex: '#6D1A2A' },
  { id: 'pink', name: 'Pink', hex: '#E0457B' },
  { id: 'violett', name: 'Violet', hex: '#5B2C83' },
  { id: 'dunkelblau', name: 'Navy', hex: '#1B2A6B' },
  { id: 'royalblau', name: 'Royal blue', hex: '#1F4FB4' },
  { id: 'himmelblau', name: 'Sky blue', hex: '#4FA3E0' },
  { id: 'tuerkis', name: 'Turquoise', hex: '#00A3A6' },
  { id: 'mint', name: 'Mint', hex: '#7FD1B9' },
  { id: 'grasgruen', name: 'Grass green', hex: '#3A9A3A' },
  { id: 'dunkelgruen', name: 'Dark green', hex: '#1E4D2B' },
  { id: 'braun', name: 'Brown', hex: '#6B4226' },
  { id: 'beige', name: 'Beige', hex: '#D8C3A0' },
]

export const classicThread: Thread = { id: 'schwarz', name: 'Black', hex: '#151515' }

export const classicBackground = '#FFFFFF'
