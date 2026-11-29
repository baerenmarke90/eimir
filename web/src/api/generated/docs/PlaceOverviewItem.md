
# PlaceOverviewItem


## Properties

Name | Type
------------ | -------------
`city` | string
`latestOn` | Date
`matchedMoment` | [PlaceMatchedMoment](PlaceMatchedMoment.md)
`momentCount` | number
`place` | [PlaceDetail](PlaceDetail.md)
`preview` | [PlacePhoto](PlacePhoto.md)

## Example

```typescript
import type { PlaceOverviewItem } from ''

// TODO: Update the object below with actual values
const example = {
  "city": null,
  "latestOn": null,
  "matchedMoment": null,
  "momentCount": null,
  "place": null,
  "preview": null,
} satisfies PlaceOverviewItem

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlaceOverviewItem
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


