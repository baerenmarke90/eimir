# SpacesApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**agreeToSpaceDeletion**](SpacesApi.md#agreetospacedeletion) | **POST** /api/v1/spaces/{spaceId}/deletion-proposal/agreement | Agree to the partner\&#39;s proposal and delete the Space for both |
| [**createSpaceApiV1SpacesPost**](SpacesApi.md#createspaceapiv1spacespost) | **POST** /api/v1/spaces | Create the authenticated Account\&#39;s own private Space |
| [**declineSpaceConfigurationSuggestion**](SpacesApi.md#declinespaceconfigurationsuggestion) | **POST** /api/v1/spaces/{spaceId}/configuration/suggestion/decline | Leave everything as it is |
| [**endSpaceDeletionProposal**](SpacesApi.md#endspacedeletionproposal) | **DELETE** /api/v1/spaces/{spaceId}/deletion-proposal | Withdraw one\&#39;s own or decline the partner\&#39;s proposal |
| [**getPartnerPresence**](SpacesApi.md#getpartnerpresence) | **GET** /api/v1/spaces/{spaceId}/presence | Get Partner Presence |
| [**getSpaceApiV1SpacesSpaceIdGet**](SpacesApi.md#getspaceapiv1spacesspaceidget) | **GET** /api/v1/spaces/{spaceId} | Get Space |
| [**getSpaceConfiguration**](SpacesApi.md#getspaceconfiguration) | **GET** /api/v1/spaces/{spaceId}/configuration | Get Space Configuration |
| [**getSpaceConfigurationSuggestion**](SpacesApi.md#getspaceconfigurationsuggestion) | **GET** /api/v1/spaces/{spaceId}/configuration/suggestion | Get Space Configuration Suggestion |
| [**getSpaceDeletionProposal**](SpacesApi.md#getspacedeletionproposal) | **GET** /api/v1/spaces/{spaceId}/deletion-proposal | Get Space Deletion Proposal |
| [**getSpaceProfileApiV1SpacesSpaceIdProfileGet**](SpacesApi.md#getspaceprofileapiv1spacesspaceidprofileget) | **GET** /api/v1/spaces/{spaceId}/profile | Get Space Profile |
| [**leaveSpaceApiV1SpacesSpaceIdMembershipLeavePost**](SpacesApi.md#leavespaceapiv1spacesspaceidmembershipleavepost) | **POST** /api/v1/spaces/{spaceId}/membership/leave | Leave the authenticated Account\&#39;s Membership in this Space |
| [**proposeSpaceDeletion**](SpacesApi.md#proposespacedeletion) | **POST** /api/v1/spaces/{spaceId}/deletion-proposal | Propose to delete the Space together with the partner |
| [**reopenSpaceConfigurationSuggestion**](SpacesApi.md#reopenspaceconfigurationsuggestion) | **POST** /api/v1/spaces/{spaceId}/configuration/suggestion/reopen | Take one\&#39;s own answer back |
| [**suggestSpaceConfiguration**](SpacesApi.md#suggestspaceconfiguration) | **PUT** /api/v1/spaces/{spaceId}/configuration/suggestion | Suggest one change to whoever sets the shared features |
| [**touchPresence**](SpacesApi.md#touchpresence) | **POST** /api/v1/spaces/{spaceId}/presence | Touch Presence |
| [**updateSpaceConfiguration**](SpacesApi.md#updatespaceconfiguration) | **PATCH** /api/v1/spaces/{spaceId}/configuration | Update Space Configuration |
| [**updateSpaceProfileApiV1SpacesSpaceIdProfilePut**](SpacesApi.md#updatespaceprofileapiv1spacesspaceidprofileput) | **PUT** /api/v1/spaces/{spaceId}/profile | Update Space Profile |
| [**withdrawSpaceConfigurationSuggestion**](SpacesApi.md#withdrawspaceconfigurationsuggestion) | **DELETE** /api/v1/spaces/{spaceId}/configuration/suggestion | Withdraw one\&#39;s own suggestion or put its answer away |



## agreeToSpaceDeletion

> agreeToSpaceDeletion(spaceId, spaceDeletionConfirmation)

Agree to the partner\&#39;s proposal and delete the Space for both

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { AgreeToSpaceDeletionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // SpaceDeletionConfirmation
    spaceDeletionConfirmation: ...,
  } satisfies AgreeToSpaceDeletionRequest;

  try {
    const data = await api.agreeToSpaceDeletion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **spaceDeletionConfirmation** | [SpaceDeletionConfirmation](SpaceDeletionConfirmation.md) |  | |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## createSpaceApiV1SpacesPost

> SpaceView createSpaceApiV1SpacesPost()

Create the authenticated Account\&#39;s own private Space

Create a private couple Space with the caller as its first partner.  The request has no body: the founder is always the authenticated Account. Allowed only while the Account has no active Membership, and serialized per Account, so retries and concurrent requests yield exactly one Space. Invite the partner afterwards through the ordinary invitation endpoints.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { CreateSpaceApiV1SpacesPostRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  try {
    const data = await api.createSpaceApiV1SpacesPost();
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters

This endpoint does not need any parameter.

### Return type

[**SpaceView**](SpaceView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **201** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **409** | &#x60;ACCOUNT_HAS_ACTIVE_SPACE&#x60;: the Account already has an active Membership. Nothing was created; select the existing Space through &#x60;GET /auth/memberships&#x60;. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## declineSpaceConfigurationSuggestion

> SpaceConfigurationSuggestionState declineSpaceConfigurationSuggestion(spaceId, spaceConfigurationSuggestionAnswer)

Leave everything as it is

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { DeclineSpaceConfigurationSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // SpaceConfigurationSuggestionAnswer
    spaceConfigurationSuggestionAnswer: ...,
  } satisfies DeclineSpaceConfigurationSuggestionRequest;

  try {
    const data = await api.declineSpaceConfigurationSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **spaceConfigurationSuggestionAnswer** | [SpaceConfigurationSuggestionAnswer](SpaceConfigurationSuggestionAnswer.md) |  | |

### Return type

[**SpaceConfigurationSuggestionState**](SpaceConfigurationSuggestionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## endSpaceDeletionProposal

> SpaceDeletionState endSpaceDeletionProposal(spaceId)

Withdraw one\&#39;s own or decline the partner\&#39;s proposal

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { EndSpaceDeletionProposalRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies EndSpaceDeletionProposalRequest;

  try {
    const data = await api.endSpaceDeletionProposal(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceDeletionState**](SpaceDeletionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getPartnerPresence

> PartnerPresenceView getPartnerPresence(spaceId)

Get Partner Presence

Return only the bounded semantic state of the other active partner.  No timestamp is exposed. Missing, stale, or absent partner presence is represented as null so this cannot become a last-seen surface.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { GetPartnerPresenceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetPartnerPresenceRequest;

  try {
    const data = await api.getPartnerPresence(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**PartnerPresenceView**](PartnerPresenceView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getSpaceApiV1SpacesSpaceIdGet

> SpaceView getSpaceApiV1SpacesSpaceIdGet(spaceId)

Get Space

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { GetSpaceApiV1SpacesSpaceIdGetRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetSpaceApiV1SpacesSpaceIdGetRequest;

  try {
    const data = await api.getSpaceApiV1SpacesSpaceIdGet(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceView**](SpaceView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getSpaceConfiguration

> SpaceConfigurationView getSpaceConfiguration(spaceId)

Get Space Configuration

Return authoritative shared module configuration and caller capability.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { GetSpaceConfigurationRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetSpaceConfigurationRequest;

  try {
    const data = await api.getSpaceConfiguration(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceConfigurationView**](SpaceConfigurationView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version. Send it unchanged in the next write request\&#39;s &#x60;If-Match&#x60; header. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getSpaceConfigurationSuggestion

> SpaceConfigurationSuggestionState getSpaceConfigurationSuggestion(spaceId)

Get Space Configuration Suggestion

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { GetSpaceConfigurationSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetSpaceConfigurationSuggestionRequest;

  try {
    const data = await api.getSpaceConfigurationSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceConfigurationSuggestionState**](SpaceConfigurationSuggestionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getSpaceDeletionProposal

> SpaceDeletionState getSpaceDeletionProposal(spaceId)

Get Space Deletion Proposal

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { GetSpaceDeletionProposalRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetSpaceDeletionProposalRequest;

  try {
    const data = await api.getSpaceDeletionProposal(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceDeletionState**](SpaceDeletionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getSpaceProfileApiV1SpacesSpaceIdProfileGet

> SpaceProfileView getSpaceProfileApiV1SpacesSpaceIdProfileGet(spaceId)

Get Space Profile

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { GetSpaceProfileApiV1SpacesSpaceIdProfileGetRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetSpaceProfileApiV1SpacesSpaceIdProfileGetRequest;

  try {
    const data = await api.getSpaceProfileApiV1SpacesSpaceIdProfileGet(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceProfileView**](SpaceProfileView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version. Send it unchanged in the next write request\&#39;s &#x60;If-Match&#x60; header. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## leaveSpaceApiV1SpacesSpaceIdMembershipLeavePost

> SpaceMembershipExitView leaveSpaceApiV1SpacesSpaceIdMembershipLeavePost(spaceId)

Leave the authenticated Account\&#39;s Membership in this Space

End only the caller\&#39;s own Membership, never the partner\&#39;s.  This route intentionally does not depend on &#x60;&#x60;Tenant&#x60;&#x60;. Once the first request commits, the normal tenant dependency correctly stops authorizing this Space; resolving the caller\&#39;s historical Membership directly is what lets a retry return the same safe ended state instead of creating another lifecycle.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { LeaveSpaceApiV1SpacesSpaceIdMembershipLeavePostRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies LeaveSpaceApiV1SpacesSpaceIdMembershipLeavePostRequest;

  try {
    const data = await api.leaveSpaceApiV1SpacesSpaceIdMembershipLeavePost(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceMembershipExitView**](SpaceMembershipExitView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## proposeSpaceDeletion

> SpaceDeletionState proposeSpaceDeletion(spaceId, spaceDeletionConfirmation)

Propose to delete the Space together with the partner

Deletes nothing: only the partner\&#39;s own confirmation does.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { ProposeSpaceDeletionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // SpaceDeletionConfirmation
    spaceDeletionConfirmation: ...,
  } satisfies ProposeSpaceDeletionRequest;

  try {
    const data = await api.proposeSpaceDeletion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **spaceDeletionConfirmation** | [SpaceDeletionConfirmation](SpaceDeletionConfirmation.md) |  | |

### Return type

[**SpaceDeletionState**](SpaceDeletionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## reopenSpaceConfigurationSuggestion

> SpaceConfigurationSuggestionState reopenSpaceConfigurationSuggestion(spaceId, spaceConfigurationSuggestionAnswer)

Take one\&#39;s own answer back

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { ReopenSpaceConfigurationSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // SpaceConfigurationSuggestionAnswer
    spaceConfigurationSuggestionAnswer: ...,
  } satisfies ReopenSpaceConfigurationSuggestionRequest;

  try {
    const data = await api.reopenSpaceConfigurationSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **spaceConfigurationSuggestionAnswer** | [SpaceConfigurationSuggestionAnswer](SpaceConfigurationSuggestionAnswer.md) |  | |

### Return type

[**SpaceConfigurationSuggestionState**](SpaceConfigurationSuggestionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## suggestSpaceConfiguration

> SpaceConfigurationSuggestionState suggestSpaceConfiguration(spaceId, spaceConfigurationSuggestionRequest)

Suggest one change to whoever sets the shared features

Changes nothing: only the configuration manager\&#39;s own write does.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { SuggestSpaceConfigurationRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // SpaceConfigurationSuggestionRequest
    spaceConfigurationSuggestionRequest: ...,
  } satisfies SuggestSpaceConfigurationRequest;

  try {
    const data = await api.suggestSpaceConfiguration(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **spaceConfigurationSuggestionRequest** | [SpaceConfigurationSuggestionRequest](SpaceConfigurationSuggestionRequest.md) |  | |

### Return type

[**SpaceConfigurationSuggestionState**](SpaceConfigurationSuggestionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## touchPresence

> PartnerPresenceView touchPresence(spaceId)

Touch Presence

Renew caller presence and return the partner\&#39;s bounded state.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { TouchPresenceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies TouchPresenceRequest;

  try {
    const data = await api.touchPresence(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**PartnerPresenceView**](PartnerPresenceView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## updateSpaceConfiguration

> SpaceConfigurationView updateSpaceConfiguration(spaceId, ifMatch, spaceConfigurationUpdate)

Update Space Configuration

Apply a typed partial update under the existing If-Match contract.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { UpdateSpaceConfigurationRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // SpaceConfigurationUpdate
    spaceConfigurationUpdate: ...,
  } satisfies UpdateSpaceConfigurationRequest;

  try {
    const data = await api.updateSpaceConfiguration(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **spaceConfigurationUpdate** | [SpaceConfigurationUpdate](SpaceConfigurationUpdate.md) |  | |

### Return type

[**SpaceConfigurationView**](SpaceConfigurationView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version. Send it unchanged in the next write request\&#39;s &#x60;If-Match&#x60; header. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | &#x60;SPACE_CONFIGURATION_MANAGEMENT_REQUIRED&#x60;: the caller may read this Space configuration but is not its persisted configuration manager. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The supplied version is no longer current. Nothing was changed; reload the latest configuration before retrying. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## updateSpaceProfileApiV1SpacesSpaceIdProfilePut

> SpaceProfileView updateSpaceProfileApiV1SpacesSpaceIdProfilePut(spaceId, ifMatch, spaceProfileUpdate)

Update Space Profile

Replace the relationship profile.  The caller supplies the version it read through &#x60;&#x60;If-Match&#x60;&#x60;. If the partner has written in the meantime, the endpoint returns 409 and changes nothing; otherwise simultaneous edits could silently overwrite each other.

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { UpdateSpaceProfileApiV1SpacesSpaceIdProfilePutRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header.
    ifMatch: ifMatch_example,
    // SpaceProfileUpdate
    spaceProfileUpdate: ...,
  } satisfies UpdateSpaceProfileApiV1SpacesSpaceIdProfilePutRequest;

  try {
    const data = await api.updateSpaceProfileApiV1SpacesSpaceIdProfilePut(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **ifMatch** | `string` | The last-read resource version, encoded as a strong ETag. Writes are rejected without this header. | [Defaults to `undefined`] |
| **spaceProfileUpdate** | [SpaceProfileUpdate](SpaceProfileUpdate.md) |  | |

### Return type

[**SpaceProfileView**](SpaceProfileView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  * ETag - Resource version. Send it unchanged in the next write request\&#39;s &#x60;If-Match&#x60; header. <br>  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The supplied version is no longer current. Nothing was changed; reload the latest state before retrying. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## withdrawSpaceConfigurationSuggestion

> SpaceConfigurationSuggestionState withdrawSpaceConfigurationSuggestion(spaceId)

Withdraw one\&#39;s own suggestion or put its answer away

### Example

```ts
import {
  Configuration,
  SpacesApi,
} from '';
import type { WithdrawSpaceConfigurationSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new SpacesApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies WithdrawSpaceConfigurationSuggestionRequest;

  try {
    const data = await api.withdrawSpaceConfigurationSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**SpaceConfigurationSuggestionState**](SpaceConfigurationSuggestionState.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)

