# InvitationsApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**acceptInvitationApiV1InvitationsAcceptPost**](InvitationsApi.md#acceptinvitationapiv1invitationsacceptpost) | **POST** /api/v1/invitations/accept | Accept Invitation |
| [**createInvitationApiV1SpacesSpaceIdInvitationsPost**](InvitationsApi.md#createinvitationapiv1spacesspaceidinvitationspost) | **POST** /api/v1/spaces/{spaceId}/invitations | Create Invitation |
| [**joinInvitationApiV1InvitationsJoinPost**](InvitationsApi.md#joininvitationapiv1invitationsjoinpost) | **POST** /api/v1/invitations/join | Join Invitation |
| [**listInvitationsApiV1SpacesSpaceIdInvitationsGet**](InvitationsApi.md#listinvitationsapiv1spacesspaceidinvitationsget) | **GET** /api/v1/spaces/{spaceId}/invitations | List Invitations |
| [**resolveInvitationApiV1InvitationsResolvePost**](InvitationsApi.md#resolveinvitationapiv1invitationsresolvepost) | **POST** /api/v1/invitations/resolve | Resolve Invitation |
| [**revokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDelete**](InvitationsApi.md#revokeinvitationapiv1spacesspaceidinvitationsinvitationiddelete) | **DELETE** /api/v1/spaces/{spaceId}/invitations/{invitationId} | Revoke Invitation |



## acceptInvitationApiV1InvitationsAcceptPost

> MembershipView acceptInvitationApiV1InvitationsAcceptPost(acceptRequest)

Accept Invitation

Accept an invitation.  This endpoint lives outside &#x60;&#x60;/spaces/...&#x60;&#x60; because the caller does not know the space yet; the token identifies it.

### Example

```ts
import {
  Configuration,
  InvitationsApi,
} from '';
import type { AcceptInvitationApiV1InvitationsAcceptPostRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new InvitationsApi();

  const body = {
    // AcceptRequest
    acceptRequest: ...,
  } satisfies AcceptInvitationApiV1InvitationsAcceptPostRequest;

  try {
    const data = await api.acceptInvitationApiV1InvitationsAcceptPost(body);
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
| **acceptRequest** | [AcceptRequest](AcceptRequest.md) |  | |

### Return type

[**MembershipView**](MembershipView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **201** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## createInvitationApiV1SpacesSpaceIdInvitationsPost

> IssuedInvitationView createInvitationApiV1SpacesSpaceIdInvitationsPost(spaceId)

Create Invitation

### Example

```ts
import {
  Configuration,
  InvitationsApi,
} from '';
import type { CreateInvitationApiV1SpacesSpaceIdInvitationsPostRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new InvitationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies CreateInvitationApiV1SpacesSpaceIdInvitationsPostRequest;

  try {
    const data = await api.createInvitationApiV1SpacesSpaceIdInvitationsPost(body);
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

[**IssuedInvitationView**](IssuedInvitationView.md)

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
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## joinInvitationApiV1InvitationsJoinPost

> JoinedSessionView joinInvitationApiV1InvitationsJoinPost(joinRequest)

Join Invitation

Create a new Account, join the Space and sign in, in one step (Cloud only).  The address is only noted and confirmed later. Whether it already belongs to an Account is neither looked up nor disclosed.

### Example

```ts
import {
  Configuration,
  InvitationsApi,
} from '';
import type { JoinInvitationApiV1InvitationsJoinPostRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new InvitationsApi();

  const body = {
    // JoinRequest
    joinRequest: ...,
  } satisfies JoinInvitationApiV1InvitationsJoinPostRequest;

  try {
    const data = await api.joinInvitationApiV1InvitationsJoinPost(body);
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
| **joinRequest** | [JoinRequest](JoinRequest.md) |  | |

### Return type

[**JoinedSessionView**](JoinedSessionView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **201** | Successful Response |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## listInvitationsApiV1SpacesSpaceIdInvitationsGet

> Array&lt;InvitationView&gt; listInvitationsApiV1SpacesSpaceIdInvitationsGet(spaceId)

List Invitations

Return open invitations without their one-time tokens.

### Example

```ts
import {
  Configuration,
  InvitationsApi,
} from '';
import type { ListInvitationsApiV1SpacesSpaceIdInvitationsGetRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new InvitationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies ListInvitationsApiV1SpacesSpaceIdInvitationsGetRequest;

  try {
    const data = await api.listInvitationsApiV1SpacesSpaceIdInvitationsGet(body);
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

[**Array&lt;InvitationView&gt;**](InvitationView.md)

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


## resolveInvitationApiV1InvitationsResolvePost

> ResolvedInvitationView resolveInvitationApiV1InvitationsResolvePost(resolveRequest)

Resolve Invitation

Show who invites, from a link token or a code, without consuming anything.

### Example

```ts
import {
  Configuration,
  InvitationsApi,
} from '';
import type { ResolveInvitationApiV1InvitationsResolvePostRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new InvitationsApi();

  const body = {
    // ResolveRequest
    resolveRequest: ...,
  } satisfies ResolveInvitationApiV1InvitationsResolvePostRequest;

  try {
    const data = await api.resolveInvitationApiV1InvitationsResolvePost(body);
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
| **resolveRequest** | [ResolveRequest](ResolveRequest.md) |  | |

### Return type

[**ResolvedInvitationView**](ResolvedInvitationView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## revokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDelete

> revokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDelete(invitationId, spaceId)

Revoke Invitation

### Example

```ts
import {
  Configuration,
  InvitationsApi,
} from '';
import type { RevokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDeleteRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new InvitationsApi();

  const body = {
    // string
    invitationId: invitationId_example,
    // string
    spaceId: spaceId_example,
  } satisfies RevokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDeleteRequest;

  try {
    const data = await api.revokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDelete(body);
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
| **invitationId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)

