import type { CollectionConfig } from 'payload'
import { managerTeamScoped, staffOnly } from '@/access/crmAccess'

export const ProtectedDocuments: CollectionConfig = {
  slug: 'protected-documents',
  admin: {
    group: 'CRM',
    useAsTitle: 'title',
    defaultColumns: ['title', 'lead', 'uploadedBy', 'createdAt'],
  },
  access: {
    create: staffOnly,
    delete: managerTeamScoped,
    read: managerTeamScoped,
    update: managerTeamScoped,
  },
  upload: {
    mimeTypes: [
      'application/pdf',
      'image/*',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    modifyResponseHeaders: ({ headers }) => {
      headers.set('Cache-Control', 'private, no-store')
      return headers
    },
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'documentType',
      type: 'select',
      required: true,
      options: [
        'passport',
        'emirates-id',
        'visa',
        'proof-of-funds',
        'reservation-form',
        'spa',
        'project-file',
        'other',
      ],
    },
    { name: 'lead', type: 'relationship', relationTo: 'leads' },
    { name: 'project', type: 'relationship', relationTo: 'projects' },
    { name: 'team', type: 'relationship', relationTo: 'teams', required: true, index: true },
    { name: 'uploadedBy', type: 'relationship', relationTo: 'users', required: true },
  ],
  versions: false,
}
