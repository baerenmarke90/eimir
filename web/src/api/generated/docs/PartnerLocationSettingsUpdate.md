
# PartnerLocationSettingsUpdate


## Properties

Name | Type
------------ | -------------
`expectedGeneration` | number
`expiresAt` | Date
`indefinite` | boolean
`level` | [SharingLevel](SharingLevel.md)
`precision` | [SharingPrecision](SharingPrecision.md)

## Example

```typescript
import type { PartnerLocationSettingsUpdate } from ''

// TODO: Update the object below with actual values
const example = {
  "expectedGeneration": null,
  "expiresAt": null,
  "indefinite": null,
  "level": null,
  "precision": null,
} satisfies PartnerLocationSettingsUpdate

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PartnerLocationSettingsUpdate
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


