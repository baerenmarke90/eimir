
# SpaceConfigurationSuggestionRequest

One shared setting and what it should become.

## Properties

Name | Type
------------ | -------------
`feature` | [SharedFeature](SharedFeature.md)
`value` | [SharedFeatureValue](SharedFeatureValue.md)

## Example

```typescript
import type { SpaceConfigurationSuggestionRequest } from ''

// TODO: Update the object below with actual values
const example = {
  "feature": null,
  "value": null,
} satisfies SpaceConfigurationSuggestionRequest

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SpaceConfigurationSuggestionRequest
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


