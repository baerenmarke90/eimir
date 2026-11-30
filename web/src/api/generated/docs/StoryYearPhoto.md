
# StoryYearPhoto

A shared moment\'s own photo, read through that moment\'s authorized media route.

## Properties

Name | Type
------------ | -------------
`attachmentId` | string
`hasThumbnail` | boolean
`kind` | string
`momentId` | string
`year` | number

## Example

```typescript
import type { StoryYearPhoto } from ''

// TODO: Update the object below with actual values
const example = {
  "attachmentId": null,
  "hasThumbnail": null,
  "kind": null,
  "momentId": null,
  "year": null,
} satisfies StoryYearPhoto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as StoryYearPhoto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


