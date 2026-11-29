
# PlaceDetail


## Properties

Name | Type
------------ | -------------
`address` | string
`archived` | boolean
`capabilities` | [ResourceCapabilities](ResourceCapabilities.md)
`city` | string
`createdAt` | Date
`createdBy` | string
`creator` | [AuthorSummary](AuthorSummary.md)
`description` | string
`geocodingSource` | string
`id` | string
`latitude` | number
`longitude` | number
`momentCount` | number
`name` | string
`postalCode` | string
`preview` | [PlacePhoto](PlacePhoto.md)
`spaceId` | string
`street` | string
`updatedAt` | Date
`version` | number

## Example

```typescript
import type { PlaceDetail } from ''

// TODO: Update the object below with actual values
const example = {
  "address": null,
  "archived": null,
  "capabilities": null,
  "city": null,
  "createdAt": null,
  "createdBy": null,
  "creator": null,
  "description": null,
  "geocodingSource": null,
  "id": null,
  "latitude": null,
  "longitude": null,
  "momentCount": null,
  "name": null,
  "postalCode": null,
  "preview": null,
  "spaceId": null,
  "street": null,
  "updatedAt": null,
  "version": null,
} satisfies PlaceDetail

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlaceDetail
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


