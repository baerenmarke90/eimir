
# SpaceConfigurationSuggestionState

``can_suggest`` is true only for the one of two people who may not decide.

## Properties

Name | Type
------------ | -------------
`canSuggest` | boolean
`suggestion` | [SpaceConfigurationSuggestionView](SpaceConfigurationSuggestionView.md)

## Example

```typescript
import type { SpaceConfigurationSuggestionState } from ''

// TODO: Update the object below with actual values
const example = {
  "canSuggest": null,
  "suggestion": null,
} satisfies SpaceConfigurationSuggestionState

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SpaceConfigurationSuggestionState
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


