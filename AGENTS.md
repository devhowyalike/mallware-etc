# Framework boundary

The framework owns reusable behavior. The application supplies content,
configuration and rules specific to its experience.

Ask what would change if another application used the same capability.
Keep the steps that stay the same in the framework, including scheduling,
state restoration, cleanup and recovery. Let the application declare what
varies. Use an optional adapter when an operation depends on a particular
renderer or platform. Test the contract with an independent example.
