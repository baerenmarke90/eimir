
# SpaceDeletionState

``can_propose`` is false without a second active member and in the demo.

## Properties

Name | Type
------------ | -------------
`canPropose` | boolean
`proposal` | [SpaceDeletionProposalView](SpaceDeletionProposalView.md)

## Example

```typescript
import type { SpaceDeletionState } from ''

// TODO: Update the object below with actual values
const example = {
  "canPropose": null,
  "proposal": null,
} satisfies SpaceDeletionState

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SpaceDeletionState
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


