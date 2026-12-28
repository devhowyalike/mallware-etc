# Framework boundary

The framework owns reusable behavior. The application supplies content,
configuration and rules specific to its experience.

Ask what would change if another application used the same capability.
Keep the steps that stay the same in the framework, including scheduling,
state restoration, cleanup and recovery. Let the application declare what
varies. Use an optional adapter when an operation depends on a particular
renderer or platform. Test the contract with an independent example.

## Test ownership

Test reusable behavior here with independent fixtures. Applications test
their configuration, integration and visitor experience. When accepting
behavior from an application, check existing coverage and bring over any
missing unit cases. Verify the framework tests before removing duplicate
assertions in the application.
