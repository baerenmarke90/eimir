
# PersonMomentPage


## Properties

Name | Type
------------ | -------------
`hasMore` | boolean
`items` | [Array&lt;PersonMomentView&gt;](PersonMomentView.md)
`nextCursor` | string
`total` | number

## Example

```typescript
import type { PersonMomentPage } from ''

// TODO: Update the object below with actual values
const example = {
  "hasMore": null,
  "items": null,
  "nextCursor": null,
  "total": null,
} satisfies PersonMomentPage

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PersonMomentPage
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


