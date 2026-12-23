import { api } from './api'
export { api, request } from './api'
export const socketURL = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + api

export const templates = {
  meeting: {
    title: 'Meeting notes',
    intro: 'Date · Attendees',
    sections: [
      ['Agenda', 'What do we need to decide today?'],
      ['Discussion', 'Capture the key points and open questions.'],
      ['Decisions', 'What did we agree on?'],
      ['Action items', 'List each next step, its owner and due date.'],
    ],
  },
  proposal: {
    title: 'Project proposal',
    intro: 'Prepared by · Date',
    sections: [
      ['Overview', 'Describe the problem and the change you want to make.'],
      ['Goals', 'How will you measure success?'],
      ['Scope', 'What will the team deliver?'],
      ['Timeline', 'Add milestones, owners and target dates.'],
    ],
  },
  resume: {
    title: 'Resume',
    intro: 'Your name · Email · Portfolio',
    sections: [
      ['Profile', 'Summarize your experience and the role you want.'],
      ['Experience', 'Role · Company · Dates'],
      ['Education', 'Degree · Institution · Year'],
      ['Skills', 'List relevant skills and tools.'],
    ],
  },
  report: {
    title: 'Report',
    intro: 'Author · Reporting period',
    sections: [
      ['Summary', 'What is the most important finding?'],
      ['Findings', 'Summarize your evidence.'],
      ['Recommendations', 'What should change and why?'],
      ['Next steps', 'Assign owners and deadlines.'],
    ],
  },
  letter: {
    title: 'Letter',
    intro: 'Your name and address\nDate\nRecipient and address',
    sections: [
      ['', 'Dear [name],'],
      ['', 'Explain why you are writing and what you would like to happen next.'],
      ['', 'Sincerely,\nYour name'],
    ],
  },
}
export type Template = keyof typeof templates
export const templateKeys = Object.keys(templates) as Template[]

export const sections = { document: 'docs', presentation: 'slides', spreadsheet: 'sheets' } as const
export type Kind = keyof typeof sections
export const kinds = Object.keys(sections) as Kind[]
export function fileURL(kind: Kind, id: string) {
  return '/' + sections[kind || 'document'] + '/' + encodeURIComponent(id)
}
export const previewToken = () => new URLSearchParams(location.hash.slice(1)).get('view') || ''
