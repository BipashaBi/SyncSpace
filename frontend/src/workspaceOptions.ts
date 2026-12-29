import { createContext, useContext } from 'react'
import { type PreferenceStore, usePreferenceStore } from './preferenceStore'

export const settingPages = [
  ['profile', 'My Profile', 'Personalize your workspace and keep your details up to date.'],
  ['security', 'Account & Security', 'Manage how you sign in and which devices have access.'],
  [
    'appearance',
    'Appearance',
    'Personalize your workspace. Shared files and exports keep their original formatting.',
  ],
  [
    'editor',
    'Editor Preferences',
    'Choose how you work. Your preferences are private and leave shared content unchanged.',
  ],
  ['notifications', 'Notifications', 'Choose which updates you receive and review recent activity.'],
  ['privacy', 'Privacy & Sharing', 'Manage invitations and viewer and editor links for your files.'],
  ['storage', 'Storage', 'Review the space used by your files, uploads and trash.'],
  ['accessibility', 'Accessibility', 'Adjust visibility, motion and keyboard controls.'],
  ['help', 'Help & About', 'Find a guide, share feedback and learn about SyncSpace.'],
] as const

export type WorkspaceOptions = {
  invitations: boolean
  comments: boolean
  mentions: boolean
  email: boolean
  role: 'editor' | 'viewer'
  days: number
  shortcuts: boolean
}
export const optionDefaults: WorkspaceOptions = {
  invitations: true,
  comments: true,
  mentions: true,
  email: false,
  role: 'editor',
  days: 0,
  shortcuts: true,
}
export const OptionsContext = createContext<PreferenceStore<WorkspaceOptions> | null>(null)
export function useWorkspaceOptions() {
  return usePreferenceStore(useContext(OptionsContext)!)
}
export const expiryOptions = [
  [0, 'Never'],
  [1, 'After 1 day'],
  [7, 'After 7 days'],
  [30, 'After 30 days'],
] as const
