
# CollectionSearchPage


## Properties

Name | Type
------------ | -------------
`elsewhereCollectionCount` | number
`items` | [Array&lt;CollectionSearchResult&gt;](CollectionSearchResult.md)
`matchedCollectionCount` | number
`matchedItemCount` | number
`nextCursor` | string

## Example

```typescript
import type { CollectionSearchPage } from ''

// TODO: Update the object below with actual values
const example = {
  "elsewhereCollectionCount": null,
  "items": null,
  "matchedCollectionCount": null,
  "matchedItemCount": null,
  "nextCursor": null,
} satisfies CollectionSearchPage

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as CollectionSearchPage
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


