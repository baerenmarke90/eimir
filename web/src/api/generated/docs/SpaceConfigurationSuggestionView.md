
# SpaceConfigurationSuggestionView

The partner\'s suggestion, or the answer to it.

## Properties

Name | Type
------------ | -------------
`createdAt` | Date
`expiresAt` | Date
`feature` | [SharedFeature](SharedFeature.md)
`id` | string
`status` | [SuggestionStatus](SuggestionStatus.md)
`suggestedByMe` | boolean
`value` | [SharedFeatureValue](SharedFeatureValue.md)

## Example

```typescript
import type { SpaceConfigurationSuggestionView } from ''

// TODO: Update the object below with actual values
const example = {
  "createdAt": null,
  "expiresAt": null,
  "feature": null,
  "id": null,
  "status": null,
  "suggestedByMe": null,
  "value": null,
} satisfies SpaceConfigurationSuggestionView

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SpaceConfigurationSuggestionView
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


