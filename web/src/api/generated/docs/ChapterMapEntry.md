
# ChapterMapEntry

One shared moment of a Chapter at one saved place.

## Properties

Name | Type
------------ | -------------
`happenedOn` | Date
`happenedUntil` | Date
`kind` | string
`latitude` | number
`longitude` | number
`momentId` | string
`photo` | [PlacePhoto](PlacePhoto.md)
`placeId` | string
`placeName` | string
`title` | string

## Example

```typescript
import type { ChapterMapEntry } from ''

// TODO: Update the object below with actual values
const example = {
  "happenedOn": null,
  "happenedUntil": null,
  "kind": null,
  "latitude": null,
  "longitude": null,
  "momentId": null,
  "photo": null,
  "placeId": null,
  "placeName": null,
  "title": null,
} satisfies ChapterMapEntry

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as ChapterMapEntry
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


