
# ChapterOverviewItem


## Properties

Name | Type
------------ | -------------
`chapter` | [ChapterDetail](ChapterDetail.md)
`momentCount` | number
`preview` | [PlacePhoto](PlacePhoto.md)
`section` | string
`year` | number

## Example

```typescript
import type { ChapterOverviewItem } from ''

// TODO: Update the object below with actual values
const example = {
  "chapter": null,
  "momentCount": null,
  "preview": null,
  "section": null,
  "year": null,
} satisfies ChapterOverviewItem

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as ChapterOverviewItem
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


