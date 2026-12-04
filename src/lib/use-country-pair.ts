'use client'

import { useState } from 'react'
import { countryByIso, countryByName, countryForDial } from '@/data/countries'

/**
 * Phone country code + country of residence for a lead form.
 *
 * For a new lead the two follow each other until the user sets one
 * deliberately (an Indian number living in the UAE is common). For an existing
 * lead the saved values are never overwritten by the other field.
 */
export function useCountryPair({
  phone,
  residence: initialResidence,
}: {
  /** Saved phone such as "+91 98201 45821"; omit for a new lead. */
  phone?: string
  residence?: string
}) {
  const existing = phone !== undefined
  const initialPhone = phone?.match(/^(\+\d+)\s*(.*)$/)
  // Tracked by ISO code because some dial codes are shared (+1, +7).
  const [phoneIso, setPhoneIso] = useState(
    () => (initialPhone ? countryForDial(initialPhone[1], initialResidence)?.iso : 'AE') ?? '',
  )
  // Keeps an existing lead's code usable even if it isn't in the list.
  const legacyCode = initialPhone && !phoneIso ? initialPhone[1] : ''
  const [residence, setResidence] = useState(initialResidence ?? 'UAE')
  const [codeTouched, setCodeTouched] = useState(existing)
  const [residenceTouched, setResidenceTouched] = useState(existing)

  return {
    phoneIso,
    legacyCode,
    countryCode: countryByIso(phoneIso)?.dial ?? legacyCode,
    /** The local part of a saved phone number, without its country code. */
    localNumber: initialPhone?.[2] ?? phone ?? '',
    residence,
    choosePhoneCountry(iso: string) {
      setPhoneIso(iso)
      setCodeTouched(true)
      const match = countryByIso(iso)
      if (match && !residenceTouched) setResidence(match.name)
    },
    chooseResidence(name: string) {
      setResidence(name)
      setResidenceTouched(true)
      const match = countryByName(name)
      if (match && !codeTouched) setPhoneIso(match.iso)
    },
  }
}
