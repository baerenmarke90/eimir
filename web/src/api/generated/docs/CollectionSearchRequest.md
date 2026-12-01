
# CollectionSearchRequest

A search query is couple content, so it travels in the body, never in the URL.

## Properties

Name | Type
------------ | -------------
`cursor` | string
`limit` | number
`query` | string
`scope` | [CollectionScope](CollectionScope.md)

## Example

```typescript
import type { CollectionSearchRequest } from ''

// TODO: Update the object below with actual values
const example = {
  "cursor": null,
  "limit": null,
  "query": null,
  "scope": null,
} satisfies CollectionSearchRequest

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as CollectionSearchRequest
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


