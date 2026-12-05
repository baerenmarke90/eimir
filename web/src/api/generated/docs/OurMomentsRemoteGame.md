
# OurMomentsRemoteGame


## Properties

Name | Type
------------ | -------------
`agreedBy` | string
`endedBy` | string
`expiredAt` | Date
`expiresAt` | Date
`id` | string
`lastMove` | [OurMomentsLastMoveView](OurMomentsLastMoveView.md)
`moments` | [Array&lt;OurMomentsOrderMoment&gt;](OurMomentsOrderMoment.md)
`movesDone` | number
`order` | Array&lt;string&gt;
`revealed` | [Array&lt;OurMomentsRevealedPlace&gt;](OurMomentsRevealedPlace.md)
`rightCount` | number
`startedBy` | string
`status` | [CoupleGameStatus](CoupleGameStatus.md)
`turnAccountId` | string
`updatedAt` | Date

## Example

```typescript
import type { OurMomentsRemoteGame } from ''

// TODO: Update the object below with actual values
const example = {
  "agreedBy": null,
  "endedBy": null,
  "expiredAt": null,
  "expiresAt": null,
  "id": null,
  "lastMove": null,
  "moments": null,
  "movesDone": null,
  "order": null,
  "revealed": null,
  "rightCount": null,
  "startedBy": null,
  "status": null,
  "turnAccountId": null,
  "updatedAt": null,
} satisfies OurMomentsRemoteGame

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as OurMomentsRemoteGame
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


