
# AppearancePatch

Any subset of the choices, applied together or not at all.  A null palette, world, style or background follows the app design; null colours are automatic.

## Properties

Name | Type
------------ | -------------
`backgroundId` | [DiaryBackgroundId](DiaryBackgroundId.md)
`colours` | [PersonColoursId](PersonColoursId.md)
`designId` | [WirDesignId](WirDesignId.md)
`paletteId` | [WirDesignId](WirDesignId.md)
`styleId` | [WirReelStyleId](WirReelStyleId.md)
`worldId` | [MemoryWorldId](MemoryWorldId.md)

## Example

```typescript
import type { AppearancePatch } from ''

// TODO: Update the object below with actual values
const example = {
  "backgroundId": null,
  "colours": null,
  "designId": null,
  "paletteId": null,
  "styleId": null,
  "worldId": null,
} satisfies AppearancePatch

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as AppearancePatch
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


