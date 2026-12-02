
# PlaceOverviewPage


## Properties

Name | Type
------------ | -------------
`cities` | Array&lt;string&gt;
`grouped` | boolean
`hasMore` | boolean
`items` | [Array&lt;PlaceOverviewItem&gt;](PlaceOverviewItem.md)
`nextCursor` | string
`recent` | [Array&lt;PlaceRecent&gt;](PlaceRecent.md)
`total` | number

## Example

```typescript
import type { PlaceOverviewPage } from ''

// TODO: Update the object below with actual values
const example = {
  "cities": null,
  "grouped": null,
  "hasMore": null,
  "items": null,
  "nextCursor": null,
  "recent": null,
  "total": null,
} satisfies PlaceOverviewPage

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlaceOverviewPage
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


