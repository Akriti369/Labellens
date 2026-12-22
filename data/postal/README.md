# Offline Indian Postal Directory

- **File:** `in_postal_directory.json`
- **Source:** GeoNames Postal Code Data for India (`https://download.geonames.org/export/zip/IN.zip`, derived from India Post / postal authority records)
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Coverage:** `19,238` unique 6-digit Indian PIN codes mapped to `[states[], districts[], localities[]]`
- **Usage:** Read-only offline lookup in `server/src/modules/label-scan/domain/pin-reference.ts` for validating extracted city/state pairs without fabricating missing fields or making external network calls.
