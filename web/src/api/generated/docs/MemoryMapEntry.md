
# MemoryMapEntry

One readable moment at one place: a Memory, a Milestone or a HeartMoment.

## Properties

Name | Type
------------ | -------------
`happenedOn` | Date
`happenedUntil` | Date
`kind` | string
`latitude` | number
`longitude` | number
`memoryId` | string
`momentId` | string
`photo` | [PlacePhoto](PlacePhoto.md)
`placeId` | string
`placeName` | string
`previewAttachmentId` | string
`previewHasThumbnail` | boolean
`previewIsSensitive` | boolean
`title` | string

## Example

```typescript
import type { MemoryMapEntry } from ''

// TODO: Update the object below with actual values
const example = {
  "happenedOn": null,
  "happenedUntil": null,
  "kind": null,
  "latitude": null,
  "longitude": null,
  "memoryId": null,
  "momentId": null,
  "photo": null,
  "placeId": null,
  "placeName": null,
  "previewAttachmentId": null,
  "previewHasThumbnail": null,
  "previewIsSensitive": null,
  "title": null,
} satisfies MemoryMapEntry

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as MemoryMapEntry
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


