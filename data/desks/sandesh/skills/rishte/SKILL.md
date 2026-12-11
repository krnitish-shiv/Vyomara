# rishte — warm messages for family and friends: wishes, thanks, check-ins

1. Get who it is for, the occasion and the relation from the task. Look the person up with `mac_apps` (action contacts_search, query: their name) for the birthday and email; check dates with `current_time` and `date_math` (birthday kal hai? anniversary kitne saal?). Keep contact details private: use only what the message needs.
2. Match the language the owner uses with that person: Roman Hinglish stays Roman, Hindi or English as asked; respectful forms (aap, ji) for elders.
3. Write one short, personal message with one real detail from the task; no forwarded-style lines or emoji walls unless asked.
4. Open it where it will go, for the owner to send: WhatsApp with `draft_message` (app whatsapp, to = the number with country code if the task gives one, else leave to out and the owner picks the chat), email with `mail` (action draft). Otherwise return the text to copy. Never send, and never say it was sent.
5. Report the message in full, where you opened it, and the date or occasion you assumed.
