
# MappedChapter


## Properties

Name | Type
------------ | -------------
`chapterId` | string
`endOn` | Date
`photo` | [PlacePhoto](PlacePhoto.md)
`placeCount` | number
`startOn` | Date
`title` | string

## Example

```typescript
import type { MappedChapter } from ''

// TODO: Update the object below with actual values
const example = {
  "chapterId": null,
  "endOn": null,
  "photo": null,
  "placeCount": null,
  "startOn": null,
  "title": null,
} satisfies MappedChapter

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as MappedChapter
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


