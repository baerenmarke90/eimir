
# AppearanceView

The caller\'s own appearance in this Space, with what follows the app design.

## Properties

Name | Type
------------ | -------------
`backgroundFollowsDesign` | boolean
`backgroundId` | [DiaryBackgroundId](DiaryBackgroundId.md)
`colours` | [PersonColoursId](PersonColoursId.md)
`designId` | [WirDesignId](WirDesignId.md)
`paletteId` | [WirDesignId](WirDesignId.md)
`styleFollowsDesign` | boolean
`styleId` | [WirReelStyleId](WirReelStyleId.md)
`version` | number
`worldFollowsDesign` | boolean
`worldId` | [MemoryWorldId](MemoryWorldId.md)

## Example

```typescript
import type { AppearanceView } from ''

// TODO: Update the object below with actual values
const example = {
  "backgroundFollowsDesign": null,
  "backgroundId": null,
  "colours": null,
  "designId": null,
  "paletteId": null,
  "styleFollowsDesign": null,
  "styleId": null,
  "version": null,
  "worldFollowsDesign": null,
  "worldId": null,
} satisfies AppearanceView

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as AppearanceView
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


