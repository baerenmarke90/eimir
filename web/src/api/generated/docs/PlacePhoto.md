
# PlacePhoto

The couple\'s own photo of a Place, read through its moment\'s media route.

## Properties

Name | Type
------------ | -------------
`attachmentId` | string
`hasThumbnail` | boolean
`kind` | string
`momentId` | string
`occurredOn` | Date
`title` | string

## Example

```typescript
import type { PlacePhoto } from ''

// TODO: Update the object below with actual values
const example = {
  "attachmentId": null,
  "hasThumbnail": null,
  "kind": null,
  "momentId": null,
  "occurredOn": null,
  "title": null,
} satisfies PlacePhoto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlacePhoto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


