import type { CollectionConfig } from 'payload'
import { staffOnly, taskScoped } from '@/access/crmAccess'

export const CRMTasks: CollectionConfig = {
  slug: 'crm-tasks',
  admin: {
    group: 'CRM',
    useAsTitle: 'title',
    defaultColumns: ['title', 'lead', 'assignee', 'dueAt', 'status'],
  },
  access: { create: staffOnly, delete: taskScoped, read: taskScoped, update: taskScoped },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'lead', type: 'relationship', relationTo: 'leads' },
    { name: 'assignee', type: 'relationship', relationTo: 'users', required: true },
    { name: 'team', type: 'relationship', relationTo: 'teams', required: true, index: true },
    { name: 'dueAt', type: 'date', required: true, index: true },
    { name: 'status', type: 'select', defaultValue: 'open', options: ['open', 'completed'] },
  ],
  versions: false,
}
