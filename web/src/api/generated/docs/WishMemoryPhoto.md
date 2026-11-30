
# WishMemoryPhoto

A shared Memory\'s own photo, read through that Memory\'s authorized media route.

## Properties

Name | Type
------------ | -------------
`attachmentId` | string
`hasThumbnail` | boolean
`momentId` | string

## Example

```typescript
import type { WishMemoryPhoto } from ''

// TODO: Update the object below with actual values
const example = {
  "attachmentId": null,
  "hasThumbnail": null,
  "momentId": null,
} satisfies WishMemoryPhoto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as WishMemoryPhoto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


