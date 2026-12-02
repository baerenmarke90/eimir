
# CoupleExperienceQuestions


## Properties

Name | Type
------------ | -------------
`canGift` | boolean
`giftedQuestionId` | string
`kind` | [ExperienceKind](ExperienceKind.md)
`localDate` | Date
`questionIds` | Array&lt;string&gt;
`questionStates` | [Array&lt;CoupleExperienceQuestionState&gt;](CoupleExperienceQuestionState.md)
`refreshAfterSeconds` | number

## Example

```typescript
import type { CoupleExperienceQuestions } from ''

// TODO: Update the object below with actual values
const example = {
  "canGift": null,
  "giftedQuestionId": null,
  "kind": null,
  "localDate": null,
  "questionIds": null,
  "questionStates": null,
  "refreshAfterSeconds": null,
} satisfies CoupleExperienceQuestions

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as CoupleExperienceQuestions
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


