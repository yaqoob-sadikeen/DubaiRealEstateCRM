import type { CollectionConfig } from 'payload'
import { staffOnly, teamOnly } from '@/access/crmAccess'

export const BookingPayments: CollectionConfig = {
  slug: 'booking-payments',
  admin: {
    group: 'CRM',
    useAsTitle: 'reference',
    defaultColumns: ['reference', 'lead', 'amount', 'status', 'dueAt'],
  },
  access: { create: staffOnly, delete: teamOnly, read: teamOnly, update: teamOnly },
  fields: [
    { name: 'reference', type: 'text', required: true, index: true },
    { name: 'lead', type: 'relationship', relationTo: 'leads', required: true, index: true },
    { name: 'team', type: 'relationship', relationTo: 'teams', required: true, index: true },
    { name: 'deal', type: 'text', required: true },
    { name: 'amount', type: 'number', required: true },
    {
      name: 'currency',
      type: 'select',
      defaultValue: 'AED',
      options: ['AED', 'USD', 'INR', 'LKR'],
    },
    { name: 'status', type: 'select', defaultValue: 'pending', options: ['pending', 'received'] },
    { name: 'dueAt', type: 'date' },
  ],
  versions: true,
}
